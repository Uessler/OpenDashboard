import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { apiWrite, expectJson, expectProblem, teamIdFromUrl, type Team } from '../support/api';
import { devLogin, uniqueUser, type TestUser } from '../support/auth';
import { E2E_CONTEXT_OPTIONS } from '../support/locale';
import { deleteMessagesTo, invitePathFrom, waitForMessageTo } from '../support/mailpit';
import { acceptInvitationViaUi, createTeamViaUi, devLoginViaForm, inviteViaUi, teamNamesInSwitcher } from '../support/ui';

// Fase 1: equipes e convites (docs/03-plano-de-implementacao.md, "Fase 1: contrato e regras").

interface Actor {
  user: TestUser;
  context: BrowserContext;
  page: Page;
}

async function newActor(browser: Browser, label: string, loggedIn = true): Promise<Actor> {
  const user = uniqueUser(label);
  const context = await browser.newContext(E2E_CONTEXT_OPTIONS);
  const page = await context.newPage();
  if (loggedIn) await devLogin(page, user);
  return { user, context, page };
}

const usedEmails: string[] = [];

test.afterAll(async () => {
  // Os e-mails de convite ficam no Mailpit; os registros no banco são limpos
  // pelo SQL do e2e/README.md.
  await deleteMessagesTo(usedEmails);
});

test.describe('equipes e convites (fase 1)', () => {
  test('A cria equipe e convida B → B aceita pelo link do e-mail → B vê a equipe, mas não outra equipe de A', async ({
    browser,
  }) => {
    const a = await newActor(browser, 'owner');
    // B começa deslogado: o link do convite precisa levar ao login e voltar.
    const b = await newActor(browser, 'invitee', false);
    usedEmails.push(a.user.email, b.user.email);

    const sharedName = `E2E Compartilhada ${Date.now()}`;
    const privateName = `E2E Privada ${Date.now()}`;

    // 1. A cria a equipe pela interface e vira OWNER.
    const sharedId = teamIdFromUrl(await createTeamViaUi(a.page, sharedName));
    const shared = await expectJson<Team>(await a.page.request.get(`/api/teams/${sharedId}`), 200);
    expect(shared).toMatchObject({ id: sharedId, name: sharedName, myRole: 'OWNER', memberCount: 1 });

    // Segunda equipe de A, da qual B nunca participa (setup pela API).
    const priv = await expectJson<Team>(await apiWrite(a.page, 'POST', '/api/teams', { name: privateName }), 201);

    // 2. A convida B pela tela de membros.
    await inviteViaUi(a.page, sharedId, b.user.email);

    // 3. O convite chega por e-mail (Mailpit) com o link /invite/{token}.
    const mail = await waitForMessageTo(b.user.email);
    const invitePath = invitePathFrom(mail);

    // 4. B abre o link deslogado → vai para o login → dev-login → volta ao convite.
    await b.page.goto(invitePath);
    await devLoginViaForm(b.page, b.user.email, b.user.name);
    await expect(b.page).toHaveURL(new RegExp(`${invitePath}$`));
    await expect(b.page.getByText(sharedName).first()).toBeVisible();

    // 5. B aceita e vê a equipe.
    await acceptInvitationViaUi(b.page);
    await expect(b.page).toHaveURL(new RegExp(`/teams/${sharedId}`));
    const bSwitcher = await teamNamesInSwitcher(b.page);
    expect(bSwitcher).toContain(sharedName);

    const bTeams = await expectJson<Team[]>(await b.page.request.get('/api/teams'), 200);
    expect(bTeams.map((t) => t.id)).toContain(sharedId);
    expect(bTeams.find((t) => t.id === sharedId)?.myRole).toBe('MEMBER');

    // 6. Isolamento: B não vê a equipe privada de A, nem na UI nem na API.
    expect(bTeams.map((t) => t.id)).not.toContain(priv.id);
    expect(bSwitcher).not.toContain(privateName);
    await expectProblem(await b.page.request.get(`/api/teams/${priv.id}`), 404);
    await expectProblem(await b.page.request.get(`/api/teams/${priv.id}/members`), 404);
    await b.page.goto(`/teams/${priv.id}`);
    await expect(b.page.getByText(privateName)).toHaveCount(0);

    // A vê B como membro da equipe compartilhada.
    const members = await expectJson<{ email: string; role: string }[]>(
      await a.page.request.get(`/api/teams/${sharedId}/members`),
      200,
    );
    expect(members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ email: a.user.email, role: 'OWNER' }),
        expect.objectContaining({ email: b.user.email, role: 'MEMBER' }),
      ]),
    );

    await a.context.close();
    await b.context.close();
  });

  test('convite aceito por outro e-mail responde 403 invitation.email_mismatch', async ({ browser }) => {
    const a = await newActor(browser, 'owner2');
    const c = await newActor(browser, 'intruder');
    const invitee = uniqueUser('target');
    usedEmails.push(a.user.email, c.user.email, invitee.email);

    const team = await expectJson<Team>(
      await apiWrite(a.page, 'POST', '/api/teams', { name: `E2E Mismatch ${Date.now()}` }),
      201,
    );
    await expectJson(
      await apiWrite(a.page, 'POST', `/api/teams/${team.id}/invitations`, { email: invitee.email, role: 'MEMBER' }),
      201,
    );
    const token = invitePathFrom(await waitForMessageTo(invitee.email)).split('/').pop()!;

    // C (logado, outro e-mail) pode ver a prévia, mas não aceitar.
    await expectProblem(await apiWrite(c.page, 'POST', `/api/invitations/${token}/accept`), 403, 'invitation.email_mismatch');
    await expectProblem(await c.page.request.get(`/api/teams/${team.id}`), 404);

    await a.context.close();
    await c.context.close();
  });

  test('quem não é membro recebe 404 nas rotas da equipe', async ({ browser }) => {
    const a = await newActor(browser, 'owner3');
    const outsider = await newActor(browser, 'outsider');
    usedEmails.push(a.user.email, outsider.user.email);

    const team = await expectJson<Team>(
      await apiWrite(a.page, 'POST', '/api/teams', { name: `E2E Isolada ${Date.now()}` }),
      201,
    );
    const p = outsider.page;
    await expectProblem(await p.request.get(`/api/teams/${team.id}`), 404);
    await expectProblem(await p.request.get(`/api/teams/${team.id}/members`), 404);
    await expectProblem(await p.request.get(`/api/teams/${team.id}/invitations`), 404);
    await expectProblem(await apiWrite(p, 'PATCH', `/api/teams/${team.id}`, { name: 'hack' }), 404);
    await expectProblem(
      await apiWrite(p, 'POST', `/api/teams/${team.id}/invitations`, { email: outsider.user.email, role: 'OWNER' }),
      404,
    );
    // Id inexistente também é 404, com o mesmo formato (não revela existência).
    await expectProblem(await p.request.get('/api/teams/00000000-0000-7000-8000-000000000000'), 404);

    await a.context.close();
    await outsider.context.close();
  });
});
