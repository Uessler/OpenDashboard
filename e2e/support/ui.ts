import { expect, type Page } from '@playwright/test';

/**
 * Seletores da interface concentrados num lugar só. Usam papéis e nomes
 * acessíveis em pt-BR e en (a interface passa pelo i18n). Se o front mudar
 * um rótulo, ajuste aqui.
 */
const RX = {
  teamName: /^(nome da equipe|nome|team name|name)$/i,
  createTeam: /^(criar equipe|criar|create team|create)$/i,
  inviteEmail: /^(e-mail|email)$/i,
  inviteSubmit: /^(enviar convite|send invitation)$/i,
  // "{equipe}, trocar de equipe": o nome começa pelo texto visível (WCAG 2.5.3).
  switchTeam: /, (trocar de equipe|switch team)$/i,
  accept: /^(aceitar( convite)?|accept( invitation)?)$/i,
  devEmail: /^(e-mail|email)$/i,
  devName: /^(nome|name)$/i,
  devSubmit: /^(entrar em modo dev|sign in .*dev.*)$/i,
};

/** Cria uma equipe pela tela /teams/new e devolve a URL final (/teams/:id). */
export async function createTeamViaUi(page: Page, name: string): Promise<string> {
  await page.goto('/teams/new');
  await page.getByLabel(RX.teamName).fill(name);
  await page.getByRole('button', { name: RX.createTeam }).click();
  await expect(page).toHaveURL(/\/teams\/[0-9a-f-]{36}/i);
  return page.url();
}

/** Convida um e-mail pela tela de membros (papel padrão do formulário). */
export async function inviteViaUi(page: Page, teamId: string, email: string): Promise<void> {
  await page.goto(`/teams/${teamId}/members`);
  await page.getByLabel(RX.inviteEmail).fill(email);
  const created = page.waitForResponse(
    (r) => r.url().endsWith(`/api/teams/${teamId}/invitations`) && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: RX.inviteSubmit }).click();
  expect((await created).status(), 'POST /invitations deveria responder 201').toBe(201);
}

/** Preenche o formulário de dev-login na tela /login. */
export async function devLoginViaForm(page: Page, email: string, name: string): Promise<void> {
  await expect(page).toHaveURL(/\/login(\?|$)/);
  await page.getByLabel(RX.devEmail).fill(email);
  await page.getByLabel(RX.devName).fill(name);
  await page.getByRole('button', { name: RX.devSubmit }).click();
}

export async function acceptInvitationViaUi(page: Page): Promise<void> {
  await page.getByRole('button', { name: RX.accept }).click();
}

/**
 * Nomes das equipes listadas no seletor de equipe (dropdown da barra lateral).
 * Abre o menu, lê os itens e fecha com Escape.
 */
export async function teamNamesInSwitcher(page: Page): Promise<string[]> {
  await page.getByRole('button', { name: RX.switchTeam }).first().click();
  const items = page.getByRole('menuitem');
  await expect(items.first()).toBeVisible();
  const names = (await items.allInnerTexts()).map((n) => n.trim());
  await page.keyboard.press('Escape');
  return names;
}
