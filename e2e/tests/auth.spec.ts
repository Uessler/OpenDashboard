import { expect, test, type Page } from '@playwright/test';
import { devLogin, uniqueUser } from '../support/auth';

// Textos aceitos em pt-BR e en, já que a interface passa pelo i18n.
const LOGOUT = /^(sair|logout|log out|sign out)$/i;
// O nome começa pelo texto visível (WCAG 2.5.3): "{nome}, conta" / "{name}, account".
const USER_MENU = /, (conta|account)$/i;
const DEV_SUBMIT = /^(entrar em modo dev|sign in .*dev.*)$/i;

async function logoutViaUserMenu(page: Page): Promise<void> {
  // O logout fica no menu do avatar (UserMenu), no topo do app shell.
  const logout = page.getByRole('menuitem', { name: LOGOUT }).or(page.getByRole('button', { name: LOGOUT }));
  if (!(await logout.first().isVisible())) {
    await page.getByRole('button', { name: USER_MENU }).click();
  }
  await logout.first().click();
}

test.describe('autenticação (fase 0)', () => {
  test('sem sessão, a página inicial manda para /login', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login(\?|$)/);
  });

  test('dev-login → vê o próprio nome → logout', async ({ page }) => {
    const user = uniqueUser('login');

    // 1. dev-login
    await devLogin(page, user);

    // O contrato de /api/me devolve o usuário recém-criado.
    const me = await page.request.get('/api/me');
    expect(me.status()).toBe(200);
    expect(me.headers()['content-type']).toContain('application/json');
    const body = (await me.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ email: user.email, name: user.name });
    expect(typeof body.id).toBe('string');
    expect(body).toHaveProperty('avatarUrl');
    expect(body).toHaveProperty('locale');

    // 2. vê o próprio nome ("Olá, {nome}")
    await page.goto('/');
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByText(user.name, { exact: false }).first()).toBeVisible();

    // A sessão sobrevive a um reload (critério 1.4).
    await page.reload();
    await expect(page.getByText(user.name, { exact: false }).first()).toBeVisible();

    // 3. logout pelo menu do avatar
    await logoutViaUserMenu(page);

    await expect(page).toHaveURL(/\/login(\?|$)/);

    // A sessão foi encerrada no servidor, não só no front.
    const after = await page.request.get('/api/me');
    expect(after.status()).toBe(401);

    // E voltar para a raiz pede login de novo.
    await page.goto('/');
    await expect(page).toHaveURL(/\/login(\?|$)/);
  });

  test('dev-login pelo formulário da tela de login → logout logo em seguida', async ({ page }) => {
    // Cobre o fluxo 100% pela UI. O dev-login troca a sessão e apaga o cookie
    // XSRF-TOKEN; o logout feito logo depois (sem outro GET no meio) precisa
    // continuar funcionando.
    const user = uniqueUser('form');

    await page.goto('/login');
    await page.getByLabel(/^(e-mail|email)$/i).fill(user.email);
    await page.getByLabel(/^(nome|name)$/i).fill(user.name);
    await page.getByRole('button', { name: DEV_SUBMIT }).click();

    await expect(page).not.toHaveURL(/\/login/);
    // Na fase 1, "/" redireciona para a última equipe ou para /teams/new; o nome
    // continua visível no menu do usuário (topo do app shell).
    await expect(page.getByText(user.name, { exact: false }).first()).toBeVisible();

    const logoutResponse = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/logout' && r.request().method() === 'POST',
    );
    await logoutViaUserMenu(page);
    expect((await logoutResponse).status(), 'POST /logout deveria responder 204').toBe(204);

    await expect(page).toHaveURL(/\/login(\?|$)/);
    expect((await page.request.get('/api/me')).status()).toBe(401);
  });
});
