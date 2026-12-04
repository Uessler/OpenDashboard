import { expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

export interface TestUser {
  email: string;
  name: string;
}

/**
 * Gera um usuário único por execução. O dev-login cria o usuário no banco
 * de dev e ele fica lá: use o domínio `e2e.opendashboard.test` para achar e
 * limpar esses registros depois.
 */
export function uniqueUser(label = 'user'): TestUser {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    email: `e2e-${label}-${id}@e2e.opendashboard.test`,
    name: `E2E ${label} ${id}`,
  };
}

/**
 * Garante que o cookie XSRF-TOKEN existe e devolve o valor dele.
 *
 * O backend usa CookieCsrfTokenRepository.withHttpOnlyFalse() com o handler de
 * SPA, que grava o cookie em qualquer resposta (inclusive um 401 de /api/me).
 */
export async function csrfToken(request: APIRequestContext, context: BrowserContext): Promise<string> {
  const existing = (await context.cookies()).find((c) => c.name === 'XSRF-TOKEN');
  if (existing) return existing.value;

  await request.get('/api/me');
  const cookie = (await context.cookies()).find((c) => c.name === 'XSRF-TOKEN');
  expect(cookie, 'o backend deveria gravar o cookie XSRF-TOKEN (CSRF no modo SPA)').toBeDefined();
  return cookie!.value;
}

/**
 * Faz o dev-login pela API (POST /api/dev/login), compartilhando os cookies
 * com o navegador da página. Depois disso, `page.goto('/')` já está logado.
 */
export async function devLogin(page: Page, user: TestUser): Promise<void> {
  const request = page.request;
  const token = await csrfToken(request, page.context());

  const response = await request.post('/api/dev/login', {
    data: { email: user.email, name: user.name },
    headers: { 'X-XSRF-TOKEN': token },
  });
  expect(response.ok(), `dev-login falhou: ${response.status()} ${await response.text()}`).toBeTruthy();
}
