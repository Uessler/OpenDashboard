import { expect, type Page } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { apiWrite, expectJson } from './api';

// Fase 7: tokens pessoais e serviço MCP (docs/adr/0008 e docs/03-plano-de-implementacao.md, "Fase 7").

/** `odp_` + 32 bytes em base64url sem padding (43 caracteres). */
export const TOKEN_RX = /odp_[A-Za-z0-9_-]{43}/;

export interface AccessToken {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface CreatedAccessToken extends AccessToken {
  token: string;
}

// ---------- API (setup e verificações, com a sessão do navegador) ----------

export async function createAccessTokenApi(
  page: Page,
  name: string,
  expiresInDays: 30 | 90 | 365 | null = 30,
): Promise<CreatedAccessToken> {
  return expectJson<CreatedAccessToken>(
    await apiWrite(page, 'POST', '/api/me/access-tokens', { name, expiresInDays }),
    201,
  );
}

export async function listAccessTokensApi(page: Page): Promise<AccessToken[]> {
  return expectJson<AccessToken[]>(await page.request.get('/api/me/access-tokens'), 200);
}

// ---------- Interface ----------
// Nomes acessíveis em pt-BR e en, concentrados aqui para ajustar num lugar só.
export const MCP_RX = {
  userMenu: /, (conta|account)$/i,
  connectAi: /^(conectar uma ia|connect an ai)$/i,
  tokenName: /^(nome|name)( do token| of the token)?$/i,
  createToken: /^(criar token|gerar token|criar|create token|generate token|create)$/i,
  shownOnce: /(não será mostrado de novo|will not be shown again|won't be shown again)/i,
  revoke: /^(revogar|revoke)( token)?/i,
  confirmRevoke: /^(revogar|confirmar|revoke|confirm)( token)?$/i,
  never: /^(nunca|never)$/i,
};

/** Abre "Conectar uma IA" pelo menu do usuário (o link faz parte do critério). */
export async function openAccessTokensViaMenu(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: MCP_RX.userMenu }).click();
  await page.getByRole('menuitem', { name: MCP_RX.connectAi }).click();
  await expect(page).toHaveURL(/\/settings\/access-tokens$/);
}

/**
 * Cria um token pela tela e devolve o valor lido do campo exibido (não da área de
 * transferência). A expiração fica no padrão da tela (90 dias).
 */
export async function createTokenViaUi(page: Page, name: string): Promise<string> {
  const main = page.getByRole('main');
  await main.getByLabel(MCP_RX.tokenName).fill(name);
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/me/access-tokens',
  );
  await main.getByRole('button', { name: MCP_RX.createToken }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  expect(response.headers()['cache-control'] ?? '', 'a criação precisa de Cache-Control: no-store').toContain('no-store');

  await expect(main.getByText(MCP_RX.shownOnce)).toBeVisible();
  // O token aparece num campo (input/textarea) ou como texto; os snippets em <pre> também o trazem.
  const handle = await page.waitForFunction((source) => {
    const rx = new RegExp(source);
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('main input, main textarea')) {
      const hit = rx.exec(el.value);
      if (hit) return hit[0];
    }
    return rx.exec(document.querySelector('main')?.textContent ?? '')?.[0] ?? null;
  }, TOKEN_RX.source);
  const token = (await handle.jsonValue()) as string;
  expect(token).toMatch(new RegExp(`^${TOKEN_RX.source}$`));
  return token;
}

/** Linha do token na lista (pelo nome). */
export function tokenRow(page: Page, name: string) {
  const main = page.getByRole('main');
  return main.getByRole('row').or(main.getByRole('listitem')).filter({ hasText: name });
}

export async function revokeTokenViaUi(page: Page, name: string): Promise<void> {
  const row = tokenRow(page, name);
  await row.getByRole('button', { name: MCP_RX.revoke }).click();
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  const revoked = page.waitForResponse(
    (r) => r.request().method() === 'DELETE' && /\/api\/me\/access-tokens\/[^/]+$/.test(new URL(r.url()).pathname),
  );
  await dialog.getByRole('button', { name: MCP_RX.confirmRevoke }).click();
  expect((await revoked).status()).toBe(204);
  await expect(row).toHaveCount(0);
}

// ---------- Cliente MCP ----------

export interface ToolResult {
  isError: boolean;
  /** structuredContent, ou o JSON do primeiro bloco de texto (null se não for JSON). */
  data: unknown;
  /** Todo o texto dos blocos de conteúdo, para conferir códigos de erro. */
  text: string;
}

export interface McpSession {
  client: Client;
  call(name: string, args?: Record<string, unknown>): Promise<ToolResult>;
  /** Chama e exige sucesso; devolve os dados. */
  ok<T>(name: string, args?: Record<string, unknown>): Promise<T>;
  close(): Promise<void>;
}

/** URL do MCP pela mesma origem do front (proxy do Vite ou nginx). */
export function mcpUrl(baseURL: string): URL {
  return new URL('/mcp', baseURL);
}

/** Conecta um cliente do SDK MCP com `Authorization: Bearer <token>`. */
export async function connectMcp(baseURL: string, token: string): Promise<McpSession> {
  const client = new Client({ name: 'opendashboard-e2e', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(mcpUrl(baseURL), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);

  async function call(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
    const result = await client.callTool({ name, arguments: args });
    const blocks = (result.content ?? []) as { type: string; text?: string }[];
    const text = blocks
      .filter((b) => b.type === 'text')
      .map((b) => b.text ?? '')
      .join('\n');
    let data: unknown = result.structuredContent ?? null;
    if (data === null && text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    return { isError: result.isError === true, data, text };
  }

  return {
    client,
    call,
    async ok<T>(name: string, args: Record<string, unknown> = {}) {
      const result = await call(name, args);
      expect(result.isError, `${name} falhou: ${result.text}`).toBe(false);
      return result.data as T;
    },
    close: () => client.close(),
  };
}

/** Lista que pode vir direto ou embrulhada (`{teams: [...]}`, `{tasks: [...]}`...). */
export function asArray<T>(data: unknown, key: string): T[] {
  if (Array.isArray(data)) return data as T[];
  const wrapped = (data as Record<string, unknown> | null)?.[key];
  expect(Array.isArray(wrapped), `esperava uma lista (ou {${key}: [...]}), veio ${JSON.stringify(data)}`).toBe(true);
  return wrapped as T[];
}

/** Objeto que pode vir direto ou embrulhado (`{task: {...}}`). */
export function asObject<T>(data: unknown, key: string): T {
  const record = data as Record<string, unknown> | null;
  expect(record, `resposta vazia: esperava ${key}`).toBeTruthy();
  return ((record![key] as T | undefined) ?? (record as T));
}
