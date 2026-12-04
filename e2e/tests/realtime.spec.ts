import { expect, test, type Browser, type BrowserContextOptions } from '@playwright/test';
import { joinTeam, newActor, type Actor } from '../support/actors';
import { apiWrite, expectJson, expectProblem, type Team } from '../support/api';
import {
  STATUS_NAMES,
  card,
  column,
  createBoardApi,
  createTaskApi,
  createTeamApi,
  getBoardApi,
  statusByCategory,
  type Board,
} from '../support/boards';
import { addCommentApi, attachmentItem, commentItem, createSubtaskApi, openCommentsTab, taskPanel, textFile, uploadOkApi } from '../support/details';
import { me } from '../support/hooks';
import { deleteMessagesTo } from '../support/mailpit';
import {
  LIVE_TIMEOUT,
  RT_RX,
  closeProbe,
  countNavigations,
  openProbe,
  probeEvents,
  probeTypes,
  waitLive,
} from '../support/realtime';
import { E2E_CONTEXT_OPTIONS } from '../support/locale';

// Fase 5: tempo real e concorrência (docs/03-plano-de-implementacao.md, "E2E [L]").
//
// Dois contextos de navegador (A e B) na mesma equipe. Antes de agir, espera o indicador
// "Ao vivo" de B. Os avisos têm até 5 s para aparecer (polling, nunca sleep fixo).

const usedEmails: string[] = [];

interface Ctx {
  a: Actor;
  b: Actor & { id: string };
  team: Team;
  board: Board;
}

async function setup(browser: Browser, label: string, bOptions: BrowserContextOptions = {}): Promise<Ctx> {
  const a = await newActor(browser, label, usedEmails);
  const team = await createTeamApi(a.page, `E2E ${label} ${Date.now()}`);
  const board = await createBoardApi(a.page, team.id, `E2E Quadro ${label}`);
  const b = await newActor(browser, `${label}-b`, usedEmails, bOptions);
  await joinTeam(a, b, team.id);
  return { a, b: { ...b, id: (await me(b.page)).id }, team, board };
}

function boardUrl(ctx: Ctx, query = ''): string {
  return `/teams/${ctx.team.id}/boards/${ctx.board.id}${query}`;
}

async function closeAll(ctx: Ctx): Promise<void> {
  await ctx.a.context.close();
  await ctx.b.context.close();
}

async function patchTask(actor: Actor, taskId: string, body: Record<string, unknown>): Promise<void> {
  const current = await expectJson<{ version: number }>(await actor.page.request.get(`/api/tasks/${taskId}`), 200);
  await expectJson(await apiWrite(actor.page, 'PATCH', `/api/tasks/${taskId}`, { ...body, version: current.version }), 200);
}

test.afterAll(async () => {
  await deleteMessagesTo(usedEmails);
});

// =====================================================================
// Kanban
// =====================================================================

test.describe('tempo real no kanban (fase 5)', () => {
  test('A cria, move e renomeia um status: B vê tudo sem recarregar, em até 5 s', async ({ browser }) => {
    const ctx = await setup(browser, 'rt-kanban');
    const { a, b, board } = ctx;

    // Headers do stream na conexão real do navegador de B.
    const stream = b.page.waitForResponse((r) => r.url().endsWith(`/api/boards/${board.id}/events`));
    await b.page.goto(boardUrl(ctx));
    const response = await stream;
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('text/event-stream');
    expect(response.headers()['cache-control']).toContain('no-cache');
    expect(response.headers()['x-accel-buffering']).toBe('no');
    await waitLive(b.page);
    const navigations = countNavigations(b.page);

    // A cria.
    const title = `E2E ao vivo ${Date.now().toString(36)}`;
    const task = await createTaskApi(a.page, board.id, { title });
    await expect(card(column(b.page, STATUS_NAMES.TODO), title)).toBeVisible({ timeout: LIVE_TIMEOUT });

    // A move para Concluído.
    const done = statusByCategory(board, 'DONE');
    await expectJson(await apiWrite(a.page, 'POST', `/api/tasks/${task.id}/move`, { statusId: done.id }), 200);
    await expect(card(column(b.page, STATUS_NAMES.DONE), title)).toBeVisible({ timeout: LIVE_TIMEOUT });
    await expect(card(column(b.page, STATUS_NAMES.TODO), title)).toHaveCount(0);

    // A renomeia o status "Em andamento".
    const doing = (await getBoardApi(a.page, board.id)).statuses.find((s) => s.category === 'IN_PROGRESS')!;
    await expectJson(
      await apiWrite(a.page, 'PATCH', `/api/statuses/${doing.id}`, { name: 'Fazendo agora', version: doing.version }),
      200,
    );
    await expect(column(b.page, /^(coluna|column) fazendo agora$/i)).toBeVisible({ timeout: LIVE_TIMEOUT });

    expect(navigations(), 'B não pode ter recarregado a página').toBe(0);
    await expect(b.page.getByText(RT_RX.live).first()).toBeVisible();
    await closeAll(ctx);
  });
});

// =====================================================================
// Painel da tarefa
// =====================================================================

test.describe('tempo real no painel (fase 5)', () => {
  test('A comenta e anexa: B, com o mesmo painel aberto, vê o comentário, o contador e o anexo', async ({ browser }) => {
    const ctx = await setup(browser, 'rt-panel');
    const { a, b, board } = ctx;
    const task = await createTaskApi(a.page, board.id, { title: 'E2E painel ao vivo' });

    await b.page.goto(boardUrl(ctx, `?task=${task.id}`));
    await waitLive(b.page);
    const panel = taskPanel(b.page);
    await openCommentsTab(panel);
    await expect(panel.getByText(/(nenhum comentário|no comments)/i)).toBeVisible();

    await addCommentApi(a.page, task.id, 'Comentário de A ao vivo');
    await expect(commentItem(panel, 'Comentário de A ao vivo')).toBeVisible({ timeout: LIVE_TIMEOUT });
    await expect(panel.getByRole('tab', { name: /^(comentários|comments) \(1\)$/i })).toBeVisible({ timeout: LIVE_TIMEOUT });

    await uploadOkApi(a.page, task.id, textFile('ao-vivo.txt', 'conteúdo'));
    await expect(attachmentItem(panel, 'ao-vivo.txt')).toBeVisible({ timeout: LIVE_TIMEOUT });

    // O card do quadro (atrás do painel) também atualiza os contadores.
    const boardCard = b.page.locator(`[data-task-id="${task.id}"]`);
    await expect(boardCard.getByTitle(/^(1 comentário|1 comment)$/)).toBeVisible({ timeout: LIVE_TIMEOUT });
    await expect(boardCard.getByTitle(/^(1 anexo|1 attachment)$/)).toBeVisible({ timeout: LIVE_TIMEOUT });
    await closeAll(ctx);
  });
});

// =====================================================================
// Edição simultânea
// =====================================================================

test.describe('edição simultânea (fase 5)', () => {
  test('B edita o título sem salvar e A muda a prioridade: rascunho fica, faixa aparece e prioridade atualiza', async ({
    browser,
  }) => {
    const ctx = await setup(browser, 'rt-draft');
    const { a, b, board } = ctx;
    const task = await createTaskApi(a.page, board.id, { title: 'E2E título original', priority: 'MEDIUM' });

    await b.page.goto(boardUrl(ctx, `?task=${task.id}`));
    await waitLive(b.page);
    const panel = taskPanel(b.page);
    const titleField = panel.getByRole('textbox', { name: /^(título|title)$/i });
    await expect(titleField).toHaveValue('E2E título original');
    await titleField.fill('E2E rascunho de B');

    await patchTask(a, task.id, { priority: 'HIGH' });

    await expect(panel.getByText(RT_RX.changedBanner)).toBeVisible({ timeout: LIVE_TIMEOUT });
    await expect(panel.getByRole('combobox', { name: /^(prioridade|priority)$/i })).toContainText(/^(alta|high)$/i, {
      timeout: LIVE_TIMEOUT,
    });
    await expect(titleField).toHaveValue('E2E rascunho de B');
    await expect(titleField).toBeFocused();
    await closeAll(ctx);
  });

  test('conflito: A salva primeiro; B vê o diálogo com o texto dele, Cancelar mantém o rascunho, Recarregar traz o de A', async ({
    browser,
  }) => {
    const ctx = await setup(browser, 'rt-conflict', { permissions: ['clipboard-read', 'clipboard-write'] });
    const { a, b, board } = ctx;
    const task = await createTaskApi(a.page, board.id, { title: 'E2E título base' });

    await b.page.goto(boardUrl(ctx, `?task=${task.id}`));
    await waitLive(b.page);
    const panel = taskPanel(b.page);
    const titleField = panel.getByRole('textbox', { name: /^(título|title)$/i });
    await expect(titleField).toHaveValue('E2E título base');
    await titleField.fill('E2E título de B');

    // A salva antes.
    await patchTask(a, task.id, { title: 'E2E título de A' });
    await expect(panel.getByText(RT_RX.changedBanner)).toBeVisible({ timeout: LIVE_TIMEOUT });
    await expect(titleField).toHaveValue('E2E título de B');

    // B salva depois: 409 e diálogo com o valor que B tentou salvar.
    const save = async () => {
      const conflict = b.page.waitForResponse(
        (r) => r.url().endsWith(`/api/tasks/${task.id}`) && r.request().method() === 'PATCH',
      );
      await titleField.press('Enter');
      const response = await conflict;
      expect(response.status()).toBe(409);
      expect(((await response.json()) as { code: string }).code).toBe('task.version_conflict');
      const dialog = b.page
        .getByRole('alertdialog', { name: RT_RX.conflictTitle })
        .or(b.page.getByRole('dialog', { name: RT_RX.conflictTitle }));
      await expect(dialog.getByRole('heading', { name: RT_RX.conflictTitle })).toBeVisible();
      await expect(dialog).toContainText('E2E título de B');
      return dialog;
    };

    let dialog = await save();
    // Copiar leva o texto para a área de transferência.
    await dialog.getByRole('button', { name: RT_RX.copy }).click();
    expect(await b.page.evaluate(() => navigator.clipboard.readText())).toContain('E2E título de B');

    // Cancelar fecha sem salvar e mantém o rascunho.
    await dialog.getByRole('button', { name: RT_RX.cancel }).click();
    await expect(b.page.getByRole('heading', { name: RT_RX.conflictTitle })).toHaveCount(0);
    await expect(titleField).toHaveValue('E2E título de B');
    expect((await expectJson<{ title: string }>(await b.page.request.get(`/api/tasks/${task.id}`), 200)).title).toBe(
      'E2E título de A',
    );

    // Recarregar descarta o rascunho e mostra o título de A.
    dialog = await save();
    await dialog.getByRole('button', { name: RT_RX.reload }).click();
    await expect(b.page.getByRole('heading', { name: RT_RX.conflictTitle })).toHaveCount(0);
    await expect(titleField).toHaveValue('E2E título de A');
    await closeAll(ctx);
  });
});

// =====================================================================
// Conexão
// =====================================================================

test.describe('conexão SSE (fase 5)', () => {
  test('A apaga o quadro: B volta para a home da equipe, com aviso', async ({ browser }) => {
    const ctx = await setup(browser, 'rt-board-deleted');
    const { a, b, team, board } = ctx;
    await b.page.goto(boardUrl(ctx));
    await waitLive(b.page);

    expect((await apiWrite(a.page, 'DELETE', `/api/boards/${board.id}`)).status()).toBe(204);
    await expect(b.page).toHaveURL(new RegExp(`/teams/${team.id}/?(\\?.*)?$`), { timeout: LIVE_TIMEOUT });
    await expect(b.page.getByText(RT_RX.boardDeleted).first()).toBeVisible({ timeout: LIVE_TIMEOUT });
    await closeAll(ctx);
  });

  test('B é removido da equipe: a conexão fecha na hora, a reconexão recebe 404 e B sai do quadro', async ({ browser }) => {
    const ctx = await setup(browser, 'rt-removed');
    const { a, b, team, board } = ctx;
    await b.page.goto(boardUrl(ctx));
    await waitLive(b.page);
    // Uma conexão extra (sonda) na mesma sessão, para medir o fechamento pelo servidor.
    await openProbe(b.page, board.id);

    // Ao cair, o front confere o acesso (GET do quadro ou do /events) e recebe 404.
    const refused = b.page.waitForResponse(
      (r) =>
        r.status() === 404 &&
        (r.url().endsWith(`/api/boards/${board.id}/events`) || r.url().endsWith(`/api/boards/${board.id}`)),
      { timeout: LIVE_TIMEOUT },
    );
    expect((await apiWrite(a.page, 'DELETE', `/api/teams/${team.id}/members/${b.id}`)).status()).toBe(204);

    // O servidor fecha a conexão na hora (a sonda vê o erro bem antes do prazo).
    await expect
      .poll(() => b.page.evaluate(() => (window as unknown as { __sseErrors?: number }).__sseErrors ?? 0), {
        timeout: 2_000,
        message: 'a conexão SSE de B não foi fechada ao remover o membro',
      })
      .toBeGreaterThan(0);
    await refused;

    // O front não insiste: sai do quadro e não mostra "Ao vivo".
    await expect(b.page).not.toHaveURL(new RegExp(`/boards/${board.id}`), { timeout: LIVE_TIMEOUT });
    await expect(b.page.getByText(RT_RX.live)).toHaveCount(0);
    // Reconectar direto também é recusado.
    await expectProblem(await b.page.request.get(`/api/boards/${board.id}/events`), 404, 'resource.not_found');
    await closeAll(ctx);
  });

  test('/events: quem não é membro recebe 404 e quem não está logado recebe 401 em JSON', async ({ browser }) => {
    const ctx = await setup(browser, 'rt-access');
    const { board } = ctx;
    const outsider = await newActor(browser, 'rt-access-outsider', usedEmails);
    await expectProblem(await outsider.page.request.get(`/api/boards/${board.id}/events`), 404, 'resource.not_found');

    const anonymous = await browser.newContext(E2E_CONTEXT_OPTIONS);
    const anonPage = await anonymous.newPage();
    const res = await anonPage.request.get(`/api/boards/${board.id}/events`, { headers: { Accept: 'text/event-stream' } });
    expect(res.status()).toBe(401);
    expect(res.headers()['content-type']).toMatch(/application\/(problem\+)?json/);

    await outsider.context.close();
    await anonymous.close();
    await closeAll(ctx);
  });

  test('protocolo: ready, avisos com os campos do contrato, nada de falha nem de hook', async ({ browser }) => {
    const ctx = await setup(browser, 'rt-protocol');
    const { a, b, board } = ctx;
    const aId = (await me(a.page)).id;
    await b.page.goto(`/teams/${ctx.team.id}`);
    await openProbe(b.page, board.id);

    // Requisições que falham (rollback ou validação) e hooks não geram aviso.
    const invalid = await apiWrite(a.page, 'POST', `/api/boards/${board.id}/tasks`, {
      title: 'E2E nunca existe',
      hooks: [{ trigger: 'STATUS_CHANGED_TO', recipientIds: [aId] }],
    });
    expect(invalid.status()).toBe(400);

    const task = await createTaskApi(a.page, board.id, { title: 'E2E protocolo' });
    await expectJson(
      await apiWrite(a.page, 'POST', `/api/tasks/${task.id}/hooks`, { trigger: 'ANY_CHANGE', recipientIds: [aId] }),
      201,
    );
    const stale = await apiWrite(a.page, 'PATCH', `/api/tasks/${task.id}`, { title: 'x', version: task.version + 5 });
    expect(stale.status()).toBe(409);
    await patchTask(a, task.id, { priority: 'HIGH' });
    const done = statusByCategory(board, 'DONE');
    await expectJson(await apiWrite(a.page, 'POST', `/api/tasks/${task.id}/move`, { statusId: done.id }), 200);
    const sub = await createSubtaskApi(a.page, board.id, task.id, { title: 'E2E sub protocolo' });
    await addCommentApi(a.page, task.id, 'oi');
    await uploadOkApi(a.page, task.id, textFile('p.txt', 'p'));
    await expectJson(await apiWrite(a.page, 'POST', `/api/boards/${board.id}/labels`, { name: 'E2E rt', color: 'red' }), 201);
    expect((await apiWrite(a.page, 'DELETE', `/api/tasks/${sub.id}`)).status()).toBe(204);

    // Uma conexão só: quando o último aviso (task.deleted) chega, os anteriores já chegaram.
    await expect.poll(() => probeTypes(b.page), { timeout: LIVE_TIMEOUT }).toContain('task.deleted');
    const events = await probeEvents(b.page);
    // O move gera task.moved e task.updated (a ordem entre os dois não importa).
    expect(events.map((e) => e.type).sort()).toEqual(
      [
        'ready',
        'task.created',
        'task.updated', // prioridade
        'task.moved',
        'task.updated', // status
        'task.created', // subtarefa
        'task.comments_changed',
        'task.attachments_changed',
        'board.updated', // etiqueta
        'task.deleted',
      ].sort(),
    );

    // "O parentId vai quando a tarefa é subtarefa": ausente e null valem como "sem pai".
    const data = (type: string, nth = 0) => {
      const parsed = JSON.parse(events.filter((e) => e.type === type)[nth]!.data) as Record<string, unknown>;
      const lifecycle = ['task.created', 'task.updated', 'task.moved', 'task.deleted'].includes(type);
      return lifecycle ? { ...parsed, parentId: parsed.parentId ?? null } : parsed;
    };
    expect(data('task.created')).toEqual({ taskId: task.id, parentId: null, actorId: aId });
    expect(data('task.created', 1)).toEqual({ taskId: sub.id, parentId: task.id, actorId: aId });
    expect(data('task.updated')).toMatchObject({ taskId: task.id, parentId: null, actorId: aId });
    expect(typeof data('task.updated').version).toBe('number');
    expect(data('task.moved')).toMatchObject({ taskId: task.id, parentId: null, actorId: aId });
    expect(data('task.comments_changed')).toEqual({ taskId: task.id, actorId: aId });
    expect(data('task.attachments_changed')).toEqual({ taskId: task.id, actorId: aId });
    expect(data('board.updated')).toEqual({ boardId: board.id, actorId: aId });
    expect(data('task.deleted')).toEqual({ taskId: sub.id, parentId: task.id, actorId: aId });
    // Nada do título "E2E nunca existe" (a criação recusada não avisou).
    expect(events.filter((e) => e.type === 'task.created')).toHaveLength(2);

    await closeProbe(b.page);
    await closeAll(ctx);
  });
});
