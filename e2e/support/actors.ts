import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { apiWrite, expectJson } from './api';
import { devLogin, uniqueUser, type TestUser } from './auth';
import { contextOptions as withLocale } from './locale';
import { invitePathFrom, waitForMessageTo } from './mailpit';

/** Uma pessoa com a própria sessão (contexto de navegador separado). */
export interface Actor {
  user: TestUser;
  context: BrowserContext;
  page: Page;
}

/**
 * Cria um usuário novo pelo dev-login. Os e-mails usados vão para `usedEmails`,
 * para o `afterAll` do spec apagar as mensagens do Mailpit.
 */
export async function newActor(
  browser: Browser,
  label: string,
  usedEmails: string[],
  contextOptions: BrowserContextOptions = {},
): Promise<Actor> {
  const user = uniqueUser(label);
  usedEmails.push(user.email);
  const context = await browser.newContext(withLocale(contextOptions));
  const page = await context.newPage();
  await devLogin(page, user);
  return { user, context, page };
}

/** Coloca `member` na equipe de `owner` pelo fluxo real de convite (e-mail no Mailpit). */
export async function joinTeam(
  owner: Actor,
  member: Actor,
  teamId: string,
  role: 'MEMBER' | 'ADMIN' = 'MEMBER',
): Promise<void> {
  await expectJson(
    await apiWrite(owner.page, 'POST', `/api/teams/${teamId}/invitations`, { email: member.user.email, role }),
    201,
  );
  const token = invitePathFrom(await waitForMessageTo(member.user.email)).split('/').pop()!;
  await expectJson(await apiWrite(member.page, 'POST', `/api/invitations/${token}/accept`), 200);
}
