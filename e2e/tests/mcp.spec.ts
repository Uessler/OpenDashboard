import { expect, request as playwrightRequest, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import { newActor, type Actor } from '../support/actors';
import { expectJson, expectProblem, type Team } from '../support/api';
import {
  cardTitlesIn,
  createBoardApi,
  createTaskApi,
  createTeamApi,
  listTasksApi,
  STATUS_NAMES,
  statusByCategory,
  type Board,
} from '../support/boards';
import { getTaskApi, historyApi, openHistoryTab, taskPanel } from '../support/details';
import { E2E_CONTEXT_OPTIONS } from '../support/locale';
import { deleteMessagesTo } from '../support/mailpit';
import {
  asArray,
  asObject,
  connectMcp,
  createAccessTokenApi,
  createTokenViaUi,
  listAccessTokensApi,
  MCP_RX,
  openAccessTokensViaMenu,
  revokeTokenViaUi,
  tokenRow,
} from '../support/mcp';

// Fase 7: acesso de LLMs por MCP com tokens pessoais (ADR 0008; docs/03-plano-de-implementacao.md,
// "Fase 7" e "Decisões da revisão da equipe (08/12/2026)").
//
// Pré-requisito a mais: o serviço mcp/ em :3100, com o proxy de /mcp no Vite (ver README).

const usedEmails: string[] = [];

test.afterAll(async () => {
  await deleteMessagesTo(usedEmails);
});

interface Me {
  id: string;
  name: string;
  email: string;
}

async function setup(browser: Parameters<typeof newActor>[0], label: string): Promise<{ a: Actor; team: Team; board: Board }> {
  const a = await newActor(browser, label, usedEmails);
  const team = await createTeamApi(a.page, `E2E ${label} ${Date.now()}`);
  const board = await createBoardApi(a.page, team.id, `E2E Quadro ${label}`);
  return { a, team, board };
}

/** Cliente HTTP sem cookies (como um cliente MCP ou um script fora do navegador). */
async function bareClient(baseURL: string, extraHTTPHeaders: Record<string, string> = {}): Promise<APIRequestContext> {
  return playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { ...E2E_CONTEXT_OPTIONS.extraHTTPHeaders, ...extraHTTPHeaders },
  });
}

function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

function expectNoSetCookie(response: APIResponse): void {
  const cookies = response.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie');
  expect(cookies, `${response.url()} não pode devolver Set-Cookie com token`).toEqual([]);
}

function requireBaseURL(baseURL: string | undefined): string {
  expect(baseURL, 'baseURL do Playwright não definida').toBeTruthy();
  return baseURL!;
}

// =====================================================================
// Serviço MCP: contrato HTTP
// =====================================================================

test.describe('serviço MCP (fase 7)', () => {
  test('POST /mcp sem Bearer odp_ responde 401 com WWW-Authenticate; GET e DELETE respondem 405', async ({ baseURL }) => {
    const http = await bareClient(requireBaseURL(baseURL));
    const initialize = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } },
    };
    const headers = { Accept: 'application/json, text/event-stream' };

    for (const authorization of [undefined, 'Bearer abc', 'Basic Zm9vOmJhcg==']) {
      const response = await http.post('/mcp', {
        data: initialize,
        headers: authorization ? { ...headers, Authorization: authorization } : headers,
      });
      expect(response.status(), `Authorization=${authorization ?? '(nenhum)'}`).toBe(401);
      expect(response.headers()['www-authenticate'] ?? '').toMatch(/^Bearer/i);
    }

    expect((await http.get('/mcp')).status()).toBe(405);
    expect((await http.delete('/mcp')).status()).toBe(405);
    await http.dispose();
  });
});

// =====================================================================
// Fluxo completo: token pela tela → cliente MCP → quadro e histórico → revogar
// =====================================================================

test.describe('LLM com token pessoal (fase 7)', () => {
  test('cria o token pela tela, usa list_teams → get_board → create_task → move_task(top) → update_task e revoga', async ({
    browser,
    baseURL,
  }) => {
    const base = requireBaseURL(baseURL);
    const { a, team, board } = await setup(browser, 'llm-flow');
    const me = await expectJson<Me>(await a.page.request.get('/api/me'), 200);
    const todo = statusByCategory(board, 'TODO');
    const doing = statusByCategory(board, 'IN_PROGRESS');
    // Já existe uma tarefa em andamento: move_task(top) precisa colocar a nova acima dela.
    await createTaskApi(a.page, board.id, { title: 'E2E já em andamento', statusId: doing.id });

    // ---- 1. Token pela tela "Conectar uma IA" ----
    const tokenName = `E2E MCP ${Date.now()}`;
    await openAccessTokensViaMenu(a.page);
    const token = await createTokenViaUi(a.page, tokenName);
    // Instruções prontas com a origem atual (Claude Code e JSON genérico).
    const main = a.page.getByRole('main');
    await expect(main.getByText(`${new URL(base).origin}/mcp`).first()).toBeVisible();
    await expect(main.getByText(/claude mcp add --transport http opendashboard/).first()).toBeVisible();
    await expect(main.getByText(/mcpServers/).first()).toBeVisible();

    // Na lista: prefixo `odp_` + 6 caracteres e "nunca" usado.
    await a.page.reload();
    const row = tokenRow(a.page, tokenName);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(token.slice(0, 10));
    await expect(row).not.toContainText(token);
    await expect(row.getByText(MCP_RX.never)).toBeVisible();

    // ---- 2. Cliente MCP ----
    const mcp = await connectMcp(base, token);
    try {
      const tools = (await mcp.client.listTools()).tools.map((t) => t.name);
      expect(tools).toEqual(
        expect.arrayContaining([
          'get_me',
          'list_teams',
          'list_boards',
          'get_board',
          'search_tasks',
          'get_task',
          'create_task',
          'update_task',
          'move_task',
          'log_time',
        ]),
      );

      const who = asObject<Me>(await mcp.ok('get_me'), 'user');
      expect(who.id).toBe(me.id);

      const teams = asArray<{ id: string }>(await mcp.ok('list_teams'), 'teams');
      expect(teams.map((t) => t.id)).toContain(team.id);

      const boards = asArray<{ id: string }>(await mcp.ok('list_boards', { teamId: team.id }), 'boards');
      expect(boards.map((b) => b.id)).toContain(board.id);

      const fullBoard = asObject<{ statuses: { id: string }[] }>(await mcp.ok('get_board', { boardId: board.id }), 'board');
      expect(fullBoard.statuses.map((s) => s.id)).toEqual(expect.arrayContaining([todo.id, doing.id]));

      const created = asObject<{ id: string; status: { id: string } }>(
        await mcp.ok('create_task', {
          boardId: board.id,
          title: 'E2E criada pela LLM',
          description: 'Descrição vinda da LLM',
          statusId: todo.id,
          priority: 'LOW',
        }),
        'task',
      );
      expect(created.status.id).toBe(todo.id);

      await mcp.ok('move_task', { taskId: created.id, statusId: doing.id, position: 'top' });
      await mcp.ok('update_task', { taskId: created.id, title: 'E2E editada pela LLM', priority: 'HIGH' });

      const found = asArray<{ id: string }>(
        await mcp.ok('search_tasks', { boardId: board.id, text: 'editada pela LLM' }),
        'tasks',
      );
      expect(found.map((t) => t.id)).toEqual([created.id]);

      const viaMcp = asObject<{ title: string; status: { id: string }; priority: string; creator: { id: string } }>(
        await mcp.ok('get_task', { taskId: created.id }),
        'task',
      );
      expect(viaMcp).toMatchObject({ title: 'E2E editada pela LLM', status: { id: doing.id }, priority: 'HIGH', creator: { id: me.id } });

      // ---- 3. Conferência pela sessão do navegador ----
      const detail = await getTaskApi(a.page, created.id);
      expect(detail).toMatchObject({ title: 'E2E editada pela LLM', statusId: doing.id, priority: 'HIGH' });
      const inProgress = (await listTasksApi(a.page, board.id)).filter((t) => t.statusId === doing.id);
      expect(inProgress.map((t) => t.title)).toEqual(['E2E editada pela LLM', 'E2E já em andamento']);

      // Histórico: tudo como feito pelo próprio usuário (sem marca de "via MCP").
      const history = await historyApi(a.page, created.id);
      expect(history.map((h) => h.field)).toEqual(expect.arrayContaining(['created', 'status', 'title', 'priority']));
      for (const entry of history) expect(entry.actor.id).toBe(me.id);

      // Quadro e painel na interface.
      await a.page.goto(`/teams/${team.id}/boards/${board.id}`);
      await expect
        .poll(() => cardTitlesIn(a.page, STATUS_NAMES.IN_PROGRESS, ['E2E editada pela LLM', 'E2E já em andamento']))
        .toEqual(['E2E editada pela LLM', 'E2E já em andamento']);
      await a.page.goto(`/teams/${team.id}/boards/${board.id}?task=${created.id}`);
      const panel = taskPanel(a.page);
      await openHistoryTab(panel);
      const timeline = panel.getByRole('tabpanel');
      await expect(timeline.getByText(/status.*A fazer.*Em andamento/i)).toBeVisible();
      await expect(timeline.getByText(/prioridade.*Baixa.*Alta/i)).toBeVisible();
      await expect(timeline.getByText(a.user.name).first()).toBeVisible();
      await expect(timeline.getByText(/\bmcp\b/i)).toHaveCount(0);

      // Último uso registrado.
      const listed = (await listAccessTokensApi(a.page)).find((t) => t.name === tokenName);
      expect(listed?.lastUsedAt, 'lastUsedAt deveria ter sido gravado').toBeTruthy();

      // ---- 4. Revogar pela tela ----
      await a.page.goto('/settings/access-tokens');
      await revokeTokenViaUi(a.page, tokenName);

      // MCP: o serviço só confere o prefixo; a API responde 401 e o resultado vem como isError.
      const after = await mcp.call('get_me');
      expect(after.isError).toBe(true);
      expect(after.text).toContain('auth.invalid_token');
    } finally {
      await mcp.close();
    }

    // API direta: 401 auth.invalid_token com WWW-Authenticate: Bearer.
    const http = await bareClient(base, bearer(token));
    const revoked = await http.get('/api/me');
    await expectProblem(revoked, 401, 'auth.invalid_token');
    expect(revoked.headers()['www-authenticate'] ?? '').toMatch(/^Bearer/i);
    expectNoSetCookie(revoked);
    await http.dispose();

    await a.context.close();
  });
});

// =====================================================================
// Isolamento, escopo e sessão ignorada (pela mesma origem do navegador)
// =====================================================================

test.describe('token pessoal: isolamento e escopo (fase 7)', () => {
  test('token de outra equipe recebe 404 em get_task e na API', async ({ browser, baseURL }) => {
    const base = requireBaseURL(baseURL);
    const { a, board } = await setup(browser, 'mcp-owner');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E secreta da equipe A' });
    const b = await newActor(browser, 'mcp-outsider', usedEmails);
    await createTeamApi(b.page, `E2E mcp-outsider ${Date.now()}`);
    const { token } = await createAccessTokenApi(b.page, 'E2E token da B');

    const mcp = await connectMcp(base, token);
    try {
      const result = await mcp.call('get_task', { taskId: task.id });
      expect(result.isError).toBe(true);
      expect(result.text).toContain('resource.not_found');
      expect(result.text).not.toContain('E2E secreta');

      const boards = await mcp.call('get_board', { boardId: board.id });
      expect(boards.isError).toBe(true);
      expect(boards.text).toContain('resource.not_found');

      const write = await mcp.call('update_task', { taskId: task.id, title: 'E2E invadida' });
      expect(write.isError).toBe(true);
    } finally {
      await mcp.close();
    }

    const http = await bareClient(base, bearer(token));
    await expectProblem(await http.get(`/api/tasks/${task.id}`), 404, 'resource.not_found');
    await expectProblem(await http.get(`/api/boards/${board.id}/tasks`), 404, 'resource.not_found');
    await http.dispose();
    expect((await getTaskApi(a.page, task.id)).title).toBe('E2E secreta da equipe A');

    await a.context.close();
    await b.context.close();
  });

  test('fora do escopo responde 403 auth.token_scope, sem Set-Cookie e sem CSRF; o token ganha da sessão', async ({
    browser,
    baseURL,
  }) => {
    const base = requireBaseURL(baseURL);
    const { a, board } = await setup(browser, 'mcp-scope');
    const me = await expectJson<Me>(await a.page.request.get('/api/me'), 200);
    const { token, id: tokenId } = await createAccessTokenApi(a.page, 'E2E token de escopo');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E não pode ser apagada' });
    const http = await bareClient(base, bearer(token));

    // Dentro do escopo: lê e cria sem cookie e sem X-XSRF-TOKEN, e nada de Set-Cookie.
    const read = await http.get('/api/me');
    expect(read.status()).toBe(200);
    expectNoSetCookie(read);
    const created = await http.post(`/api/boards/${board.id}/tasks`, { data: { title: 'E2E criada com token' } });
    expect(created.status(), await created.text()).toBe(201);
    expectNoSetCookie(created);

    // Fora do escopo.
    const scope = async (response: APIResponse) => {
      await expectProblem(response, 403, 'auth.token_scope');
      expectNoSetCookie(response);
    };
    await scope(await http.delete(`/api/tasks/${task.id}`));
    await scope(await http.get('/api/me/access-tokens'));
    await scope(await http.post('/api/me/access-tokens', { data: { name: 'E2E token criado por token', expiresInDays: 30 } }));
    await scope(await http.delete(`/api/me/access-tokens/${tokenId}`));
    await scope(await http.post(`/api/tasks/${task.id}/comments`, { data: { body: 'E2E comentário via token' } }));
    await scope(await http.get(`/api/tasks/${task.id}/history`));
    await scope(await http.patch(`/api/boards/${board.id}`, { data: { name: 'E2E renomeado', version: board.version } }));
    await scope(await http.get(`/api/boards/${board.id}/events`));
    await scope(await http.post('/logout'));
    // Ganchos ao criar tarefa são administração (bloqueante da revisão): 403 e a tarefa não nasce.
    const hookTitle = `E2E com gancho ${Date.now()}`;
    await scope(
      await http.post(`/api/boards/${board.id}/tasks`, {
        data: { title: hookTitle, hooks: [{ trigger: 'ANY_CHANGE', recipientIds: [me.id] }] },
      }),
    );
    expect((await listTasksApi(a.page, board.id)).map((t) => t.title)).not.toContain(hookTitle);
    expect((await getTaskApi(a.page, task.id)).title).toBe('E2E não pode ser apagada');
    await http.dispose();

    // O token ganha da sessão: cookie válido de A + token inválido → 401 (não usa a sessão).
    const wrong = await a.page.request.get('/api/me', { headers: bearer(`odp_${'x'.repeat(43)}`) });
    await expectProblem(wrong, 401, 'auth.invalid_token');
    expectNoSetCookie(wrong);

    // Cookie de A + token de B → age como B.
    const b = await newActor(browser, 'mcp-scope-b', usedEmails);
    const bMe = await expectJson<Me>(await b.page.request.get('/api/me'), 200);
    const { token: bToken } = await createAccessTokenApi(b.page, 'E2E token da B');
    const mixed = await expectJson<Me>(await a.page.request.get('/api/me', { headers: bearer(bToken) }), 200);
    expect(mixed.id).toBe(bMe.id);

    // Sem token, o navegador continua precisando de CSRF.
    await expectProblem(await a.page.request.post('/api/teams', { data: { name: 'E2E sem csrf' } }), 403, 'auth.csrf_invalid');

    await a.context.close();
    await b.context.close();
  });
});
