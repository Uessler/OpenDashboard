import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { apiWrite, expectJson, expectProblem, type Team } from '../support/api';
import { devLogin, uniqueUser, type TestUser } from '../support/auth';
import { E2E_CONTEXT_OPTIONS } from '../support/locale';
import {
  STATUS_NAMES,
  card,
  cardHandle,
  cardTitlesIn,
  column,
  createBoardApi,
  createBoardViaUi,
  createTaskApi,
  createTeamApi,
  dragBelow,
  dragWithMouse,
  filterPriority,
  getBoardApi,
  listTasksApi,
  moveWithKeyboard,
  openListView,
  quickCreateTask,
  statusByCategory,
  type Board,
  type TaskSummary,
} from '../support/boards';
import { deleteMessagesTo, invitePathFrom, waitForMessageTo } from '../support/mailpit';
import { RT_RX } from '../support/realtime';

// Fase 2: quadros, status, etiquetas e tarefas (docs/03-plano-de-implementacao.md, "E2E [L]").

interface Actor {
  user: TestUser;
  context: BrowserContext;
  page: Page;
}

const usedEmails: string[] = [];

async function newActor(browser: Browser, label: string): Promise<Actor> {
  const user = uniqueUser(label);
  usedEmails.push(user.email);
  const context = await browser.newContext(E2E_CONTEXT_OPTIONS);
  const page = await context.newPage();
  await devLogin(page, user);
  return { user, context, page };
}

/** Coloca `member` na equipe de `owner` pelo fluxo real de convite (e-mail no Mailpit). */
async function joinTeam(owner: Actor, member: Actor, teamId: string, role: 'MEMBER' | 'ADMIN' = 'MEMBER') {
  await expectJson(
    await apiWrite(owner.page, 'POST', `/api/teams/${teamId}/invitations`, { email: member.user.email, role }),
    201,
  );
  const token = invitePathFrom(await waitForMessageTo(member.user.email)).split('/').pop()!;
  await expectJson(await apiWrite(member.page, 'POST', `/api/invitations/${token}/accept`), 200);
}

async function setup(browser: Browser, label: string): Promise<{ a: Actor; team: Team; board: Board }> {
  const a = await newActor(browser, label);
  const team = await createTeamApi(a.page, `E2E ${label} ${Date.now()}`);
  const board = await createBoardApi(a.page, team.id, `E2E Quadro ${label}`);
  return { a, team, board };
}

test.afterAll(async () => {
  await deleteMessagesTo(usedEmails);
});

test.describe('quadros e tarefas (fase 2)', () => {
  test('fluxo principal: criar quadro → 3 colunas → criar tarefa → arrastar para Em andamento → recarregar', async ({
    browser,
  }) => {
    const a = await newActor(browser, 'kanban');
    const team = await createTeamApi(a.page, `E2E Kanban ${Date.now()}`);

    const boardId = await createBoardViaUi(a.page, team.id, 'E2E Quadro principal');

    // Nasce com os 3 status no idioma de quem criou (pt-BR no contexto do teste).
    for (const name of Object.values(STATUS_NAMES)) {
      await expect(column(a.page, name)).toBeVisible();
    }
    const board = await getBoardApi(a.page, boardId);
    expect(board.statuses.map((s) => [s.name, s.category])).toEqual([
      ['A fazer', 'TODO'],
      ['Em andamento', 'IN_PROGRESS'],
      ['Concluído', 'DONE'],
    ]);

    const title = `Tarefa E2E ${Date.now()}`;
    await quickCreateTask(a.page, STATUS_NAMES.TODO, title);

    await dragWithMouse(a.page, cardHandle(column(a.page, STATUS_NAMES.TODO), title), column(a.page, STATUS_NAMES.IN_PROGRESS));
    await expect(card(column(a.page, STATUS_NAMES.IN_PROGRESS), title)).toBeVisible();

    // Persistiu: a API confirma e, depois de recarregar, o card continua na coluna.
    const inProgress = statusByCategory(board, 'IN_PROGRESS');
    await expect
      .poll(async () => (await listTasksApi(a.page, boardId)).find((t) => t.title === title)?.statusId)
      .toBe(inProgress.id);
    await a.page.reload();
    await expect(card(column(a.page, STATUS_NAMES.IN_PROGRESS), title)).toBeVisible();
    await expect(card(column(a.page, STATUS_NAMES.TODO), title)).toHaveCount(0);

    await a.context.close();
  });

  test('soltar logo abaixo do último card coloca no fim de uma coluna com cards', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'drop-end');
    const todo = statusByCategory(board, 'TODO');
    const doing = statusByCategory(board, 'IN_PROGRESS');
    await createTaskApi(a.page, board.id, { title: 'E2E D1', statusId: doing.id });
    await createTaskApi(a.page, board.id, { title: 'E2E D2', statusId: doing.id });
    await createTaskApi(a.page, board.id, { title: 'E2E vem', statusId: todo.id });

    await a.page.goto(`/teams/${team.id}/boards/${board.id}`);
    const lastCard = a.page.locator('[data-task-id]').filter({ has: card(a.page, 'E2E D2') });
    await dragBelow(a.page, cardHandle(column(a.page, STATUS_NAMES.TODO), 'E2E vem'), lastCard);

    await expect
      .poll(async () => (await listTasksApi(a.page, board.id)).filter((t) => t.statusId === doing.id).map((t) => t.title))
      .toEqual(['E2E D1', 'E2E D2', 'E2E vem']);
    await a.context.close();
  });

  test('reordenar dentro da coluna pelo teclado', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'reorder');
    const todo = statusByCategory(board, 'TODO');
    for (const t of ['T1', 'T2', 'T3']) await createTaskApi(a.page, board.id, { title: `E2E ${t}`, statusId: todo.id });

    await a.page.goto(`/teams/${team.id}/boards/${board.id}`);
    const titles = ['E2E T1', 'E2E T2', 'E2E T3'];
    await expect.poll(() => cardTitlesIn(a.page, STATUS_NAMES.TODO, titles)).toEqual(titles);

    // T3 sobe duas posições: Espaço pega, ↑↑, Espaço solta.
    await moveWithKeyboard(a.page, cardHandle(column(a.page, STATUS_NAMES.TODO), 'E2E T3'), 'ArrowUp', 2);

    const expected = ['E2E T3', 'E2E T1', 'E2E T2'];
    await expect
      .poll(async () => (await listTasksApi(a.page, board.id)).filter((t) => t.statusId === todo.id).map((t) => t.title))
      .toEqual(expected);
    await a.page.reload();
    await expect.poll(() => cardTitlesIn(a.page, STATUS_NAMES.TODO, titles)).toEqual(expected);

    await a.context.close();
  });

  test('com filtro ativo: arraste desativado com aviso, e mudar status pelo painel respeita cards ocultos', async ({
    browser,
  }) => {
    const { a, team, board } = await setup(browser, 'filtered-move');
    const todo = statusByCategory(board, 'TODO');
    const doing = statusByCategory(board, 'IN_PROGRESS');
    // "Em andamento" já tem um card LOW, que o filtro HIGH esconde.
    await createTaskApi(a.page, board.id, { title: 'E2E oculto', priority: 'LOW', statusId: doing.id });
    const h1 = await createTaskApi(a.page, board.id, { title: 'E2E H1', priority: 'HIGH', statusId: todo.id });
    await createTaskApi(a.page, board.id, { title: 'E2E H2', priority: 'HIGH', statusId: todo.id });

    await a.page.goto(`/teams/${team.id}/boards/${board.id}?priority=HIGH`);
    await expect(card(a.page, 'E2E H1')).toBeVisible();
    await expect(a.page.getByText(/^(limpe os filtros para reordenar as tarefas\.|clear the filters to reorder tasks\.)$/i)).toBeVisible();

    // Teclado na alça não dispara move.
    let moveRequests = 0;
    a.page.on('request', (r) => {
      if (r.url().includes('/move')) moveRequests++;
    });
    const handle = cardHandle(column(a.page, STATUS_NAMES.TODO), 'E2E H2');
    if ((await handle.count()) > 0) {
      await moveWithKeyboard(a.page, handle, 'ArrowUp', 1);
    }
    expect(moveRequests).toBe(0);

    // Pelo painel, H1 vai para o fim real de "Em andamento" (depois do card oculto).
    await a.page.goto(`/teams/${team.id}/boards/${board.id}?priority=HIGH&task=${h1.id}`);
    const panel = a.page.getByRole('dialog');
    const moved = a.page.waitForResponse((r) => r.url().endsWith(`/api/tasks/${h1.id}/move`));
    await panel.getByRole('combobox', { name: /^status$/i }).click();
    await a.page.getByRole('option', { name: /^(em andamento|in progress)$/i }).click();
    const response = await moved;
    expect(response.status(), `move pelo painel com filtro: ${await response.text()}`).toBe(200);
    const order = (await listTasksApi(a.page, board.id)).filter((t) => t.statusId === doing.id).map((t) => t.title);
    expect(order).toEqual(['E2E oculto', 'E2E H1']);
    await a.context.close();
  });

  test('filtrar por prioridade na lista mantém o filtro na URL e ao trocar de visão', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'filter');
    await createTaskApi(a.page, board.id, { title: 'E2E Alta', priority: 'HIGH' });
    await createTaskApi(a.page, board.id, { title: 'E2E Baixa', priority: 'LOW' });
    await createTaskApi(a.page, board.id, { title: 'E2E Urgente', priority: 'URGENT' });

    await a.page.goto(`/teams/${team.id}/boards/${board.id}`);
    await openListView(a.page);
    await expect(a.page.getByRole('row', { name: /E2E Baixa/ })).toBeVisible();

    await filterPriority(a.page, /^(alta|high)$/i);
    await expect(a.page).toHaveURL(/[?&]priority=HIGH/);
    await expect(a.page.getByRole('row', { name: /E2E Alta/ })).toBeVisible();
    await expect(a.page.getByRole('row', { name: /E2E Baixa/ })).toHaveCount(0);
    await expect(a.page.getByRole('row', { name: /E2E Urgente/ })).toHaveCount(0);

    // O filtro vive na URL: sobrevive ao reload e à troca para o kanban.
    await a.page.reload();
    await expect(a.page.getByRole('row', { name: /E2E Baixa/ })).toHaveCount(0);
    await a.page.goto(a.page.url().replace('view=list', 'view=board'));
    await expect(a.page).toHaveURL(/[?&]priority=HIGH/);
    await expect(card(a.page, 'E2E Alta')).toBeVisible();
    await expect(card(a.page, 'E2E Baixa')).toHaveCount(0);

    await a.context.close();
  });

  test('filtro "Prazo até" na interface: dueBy na URL, inclusivo e sem tarefas sem prazo', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'dueby-ui');
    await createTaskApi(a.page, board.id, { title: 'E2E vence dia 10', dueDate: '2030-01-10' });
    await createTaskApi(a.page, board.id, { title: 'E2E vence dia 11', dueDate: '2030-01-11' });
    await createTaskApi(a.page, board.id, { title: 'E2E sem prazo' });

    await a.page.goto(`/teams/${team.id}/boards/${board.id}?view=list`);
    await expect(a.page.getByRole('row', { name: /E2E sem prazo/ })).toBeVisible();
    await a.page.getByLabel(/^(prazo até|due by)$/i).fill('2030-01-10');

    await expect(a.page).toHaveURL(/[?&]dueBy=2030-01-10/);
    await expect(a.page).not.toHaveURL(/dueBefore/);
    await expect(a.page.getByRole('row', { name: /E2E vence dia 10/ })).toBeVisible();
    await expect(a.page.getByRole('row', { name: /E2E vence dia 11/ })).toHaveCount(0);
    await expect(a.page.getByRole('row', { name: /E2E sem prazo/ })).toHaveCount(0);
    await a.context.close();
  });

  test('configurar status: criar, renomear, reordenar, apagar vazio e 409 com tarefas', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'statuses');
    const settings = `/teams/${team.id}/boards/${board.id}/settings`;
    await a.page.goto(settings);

    // Criar no fim.
    const created = a.page.waitForResponse((r) => r.url().endsWith(`/api/boards/${board.id}/statuses`) && r.request().method() === 'POST');
    await a.page.getByRole('textbox', { name: /^(nome do status|status name)$/i }).fill('Revisão');
    await a.page.getByRole('button', { name: /^(adicionar status|add status)$/i }).click();
    expect((await created).status()).toBe(201);
    let current = await getBoardApi(a.page, board.id);
    expect(current.statuses.map((s) => s.name)).toEqual(['A fazer', 'Em andamento', 'Concluído', 'Revisão']);
    const review = current.statuses[3]!;

    // Renomear (o botão "Salvar" só fica ativo na linha alterada).
    const renameField = a.page.getByRole('textbox', { name: /^(nome do status|status name) Revisão$/i });
    await renameField.fill('Revisão de código');
    const patched = a.page.waitForResponse((r) => r.url().endsWith(`/api/statuses/${review.id}`) && r.request().method() === 'PATCH');
    await a.page.getByRole('button', { name: /^(salvar|save)$/i, disabled: false }).click();
    expect((await patched).status()).toBe(200);

    // Reordenar pelo teclado na alça: sobe uma posição (fica antes de "Concluído").
    const reordered = a.page.waitForResponse((r) => r.url().endsWith(`/api/boards/${board.id}/status-order`));
    await moveWithKeyboard(a.page, a.page.getByRole('button', { name: /^(reordenar status|reorder status) Revisão de código$/i }), 'ArrowUp', 1);
    expect((await reordered).status()).toBe(200);
    current = await getBoardApi(a.page, board.id);
    expect(current.statuses.map((s) => s.name)).toEqual(['A fazer', 'Em andamento', 'Revisão de código', 'Concluído']);

    // Apagar um status vazio funciona.
    const deleted = a.page.waitForResponse((r) => r.url().endsWith(`/api/statuses/${review.id}`) && r.request().method() === 'DELETE');
    await a.page.getByRole('button', { name: /^(excluir|delete) Revisão de código$/i }).click();
    await confirmIfAsked(a.page);
    expect((await deleted).status()).toBe(204);
    current = await getBoardApi(a.page, board.id);
    expect(current.statuses.map((s) => s.name)).toEqual(['A fazer', 'Em andamento', 'Concluído']);

    // Status com tarefas: 409 status.not_empty, com mensagem traduzida na tela.
    const todo = statusByCategory(current, 'TODO');
    await createTaskApi(a.page, board.id, { title: 'E2E bloqueia exclusão', statusId: todo.id });
    await a.page.reload();
    const refused = a.page.waitForResponse((r) => r.url().endsWith(`/api/statuses/${todo.id}`) && r.request().method() === 'DELETE');
    await a.page.getByRole('button', { name: /^(excluir|delete) A fazer$/i }).click();
    await confirmIfAsked(a.page);
    const refusedResponse = await refused;
    expect(refusedResponse.status()).toBe(409);
    expect(((await refusedResponse.json()) as { code: string }).code).toBe('status.not_empty');
    await expect(a.page.getByRole('alert').filter({ hasText: /tarefa|task/i })).toBeVisible();

    await a.context.close();
  });

  // Cobre o ConflictDialog (valor tentado + Recarregar), não a faixa de atualização externa
  // (essa fica em realtime.spec.ts). Para não depender da corrida com o SSE, o rascunho começa
  // ANTES do save da outra sessão: a versão-base do rascunho fica presa na lida pelo painel, e o
  // save dá 409 qualquer que seja o momento em que o evento chega (a faixa pode ou não aparecer
  // antes; aqui não importa).
  test('painel da tarefa: 409 de versão abre o diálogo de conflito e Recarregar traz a versão salva', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'conflict');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E original' });

    // Abre pelo link compartilhável ?task=<id>.
    await a.page.goto(`/teams/${team.id}/boards/${board.id}?task=${task.id}`);
    const panel = a.page.getByRole('dialog').filter({ has: a.page.getByRole('textbox', { name: /^(título|title)$/i }) });
    const titleField = panel.getByRole('textbox', { name: /^(título|title)$/i });
    await expect(titleField).toHaveValue('E2E original');

    // Rascunho primeiro (fill não tira o foco, então ainda não salva).
    await titleField.fill('E2E minha edição');

    // Outra sessão salva antes, sobre a versão que o rascunho leu.
    await expectJson(
      await apiWrite(a.page, 'PATCH', `/api/tasks/${task.id}`, { title: 'E2E salvo por outra pessoa', version: task.version }),
      200,
    );

    const conflict = a.page.waitForResponse((r) => r.url().endsWith(`/api/tasks/${task.id}`) && r.request().method() === 'PATCH');
    await titleField.press('Enter');
    const response = await conflict;
    expect(response.status()).toBe(409);
    expect(((await response.json()) as { code: string; version?: number }).code).toBe('task.version_conflict');
    expect(JSON.parse(response.request().postData() ?? '{}')).toMatchObject({ title: 'E2E minha edição', version: task.version });

    const dialog = a.page
      .getByRole('alertdialog', { name: RT_RX.conflictTitle })
      .or(a.page.getByRole('dialog', { name: RT_RX.conflictTitle }));
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('E2E minha edição');

    await dialog.getByRole('button', { name: RT_RX.reload }).click();
    await expect(dialog).toHaveCount(0);
    await expect(titleField).toHaveValue('E2E salvo por outra pessoa');
    // Nada foi sobrescrito no servidor.
    expect((await expectJson<{ title: string }>(await a.page.request.get(`/api/tasks/${task.id}`), 200)).title).toBe(
      'E2E salvo por outra pessoa',
    );
    await a.context.close();
  });

  test('quadro de outra equipe responde 404 em todas as rotas', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'isolated');
    const label = await expectJson<{ id: string }>(
      await apiWrite(a.page, 'POST', `/api/boards/${board.id}/labels`, { name: 'E2E bug', color: 'red' }),
      201,
    );
    const task = await createTaskApi(a.page, board.id, { title: 'E2E secreta' });
    const status = board.statuses[0]!;

    const outsider = await newActor(browser, 'board-outsider');
    const p = outsider.page;
    const nf = (r: Parameters<typeof expectProblem>[0]) => expectProblem(r, 404, 'resource.not_found');

    await nf(await p.request.get(`/api/boards/${board.id}`));
    await nf(await apiWrite(p, 'PATCH', `/api/boards/${board.id}`, { name: 'x', version: board.version }));
    await nf(await apiWrite(p, 'DELETE', `/api/boards/${board.id}`));
    await nf(await p.request.get(`/api/teams/${team.id}/boards`));
    await nf(await apiWrite(p, 'POST', `/api/teams/${team.id}/boards`, { name: 'x' }));
    await nf(await apiWrite(p, 'POST', `/api/boards/${board.id}/statuses`, { name: 'x', category: 'TODO' }));
    await nf(await apiWrite(p, 'PATCH', `/api/statuses/${status.id}`, { name: 'x', version: status.version }));
    await nf(await apiWrite(p, 'PUT', `/api/boards/${board.id}/status-order`, { statusIds: board.statuses.map((s) => s.id) }));
    await nf(await apiWrite(p, 'DELETE', `/api/statuses/${status.id}`));
    await nf(await p.request.get(`/api/boards/${board.id}/labels`));
    await nf(await apiWrite(p, 'POST', `/api/boards/${board.id}/labels`, { name: 'x', color: 'red' }));
    await nf(await apiWrite(p, 'PATCH', `/api/labels/${label.id}`, { name: 'x' }));
    await nf(await apiWrite(p, 'DELETE', `/api/labels/${label.id}`));
    await nf(await p.request.get(`/api/boards/${board.id}/tasks`));
    await nf(await apiWrite(p, 'POST', `/api/boards/${board.id}/tasks`, { title: 'x' }));
    await nf(await p.request.get(`/api/tasks/${task.id}`));
    await nf(await apiWrite(p, 'PATCH', `/api/tasks/${task.id}`, { title: 'x', version: task.version }));
    await nf(await apiWrite(p, 'POST', `/api/tasks/${task.id}/move`, { statusId: status.id }));
    await nf(await apiWrite(p, 'DELETE', `/api/tasks/${task.id}`));

    // Na interface, a página do quadro não revela nada.
    await p.goto(`/teams/${team.id}/boards/${board.id}`);
    await expect(p.getByText('E2E secreta')).toHaveCount(0);
    await expect(p.getByText(board.name)).toHaveCount(0);

    // O dono continua vendo tudo.
    await expectJson(await a.page.request.get(`/api/tasks/${task.id}`), 200);
    await a.context.close();
    await outsider.context.close();
  });
});

test.describe('regras da API de tarefas (fase 2)', () => {
  test('number sequencial sem colisão em criações simultâneas', async ({ browser }) => {
    const { a, board } = await setup(browser, 'numbers');
    const created = await Promise.all(
      Array.from({ length: 12 }, (_, i) => createTaskApi(a.page, board.id, { title: `E2E N${i}` })),
    );
    expect(created.map((t) => t.number).sort((x, y) => x - y)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    await a.context.close();
  });

  test('move: after/before definem a posição; ids de outra coluna dão 400 task.invalid_position', async ({ browser }) => {
    const { a, board } = await setup(browser, 'move');
    const todo = statusByCategory(board, 'TODO');
    const doing = statusByCategory(board, 'IN_PROGRESS');
    const [t1, t2, t3] = [
      await createTaskApi(a.page, board.id, { title: 'E2E M1', statusId: todo.id }),
      await createTaskApi(a.page, board.id, { title: 'E2E M2', statusId: todo.id }),
      await createTaskApi(a.page, board.id, { title: 'E2E M3', statusId: todo.id }),
    ];
    const order = async (statusId: string) =>
      (await listTasksApi(a.page, board.id)).filter((t) => t.statusId === statusId).map((t) => t.title);

    // M3 entre M1 (acima) e M2 (abaixo).
    const moved = await expectJson<TaskSummary>(
      await apiWrite(a.page, 'POST', `/api/tasks/${t3!.id}/move`, { statusId: todo.id, afterTaskId: t1!.id, beforeTaskId: t2!.id }),
      200,
    );
    expect(moved.version).toBeGreaterThan(t3!.version);
    expect(await order(todo.id)).toEqual(['E2E M1', 'E2E M3', 'E2E M2']);
    // Posições crescem em ordem byte a byte (COLLATE "C").
    const positions = (await listTasksApi(a.page, board.id)).filter((t) => t.statusId === todo.id).map((t) => t.position);
    expect([...positions].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))).toEqual(positions);

    // Coluna vazia: sem after/before.
    await expectJson(await apiWrite(a.page, 'POST', `/api/tasks/${t1!.id}/move`, { statusId: doing.id }), 200);
    expect(await order(doing.id)).toEqual(['E2E M1']);

    // Vizinho que não está no status de destino → 400.
    await expectProblem(
      await apiWrite(a.page, 'POST', `/api/tasks/${t2!.id}/move`, { statusId: doing.id, afterTaskId: t3!.id }),
      400,
      'task.invalid_position',
    );
    // after e before invertidos (after abaixo de before) também são inválidos.
    await expectProblem(
      await apiWrite(a.page, 'POST', `/api/tasks/${t1!.id}/move`, { statusId: todo.id, afterTaskId: t2!.id, beforeTaskId: t3!.id }),
      400,
      'task.invalid_position',
    );

    // Crescimento da chave: inserir sempre no mesmo intervalo (logo abaixo de M3)
    // faz a chave convergir; a ordem precisa continuar certa e as posições ordenadas
    // byte a byte (o backend pode rebalancear a coluna).
    const anchor = await createTaskApi(a.page, board.id, { title: 'E2E M0', statusId: todo.id });
    // ordem atual da coluna: M3, M2, M0
    for (let i = 0; i < 40; i++) {
      const [mover, below] = i % 2 === 0 ? [anchor, t2!] : [t2!, anchor];
      await expectJson(
        await apiWrite(a.page, 'POST', `/api/tasks/${mover.id}/move`, {
          statusId: todo.id,
          afterTaskId: t3!.id,
          beforeTaskId: below.id,
        }),
        200,
      );
    }
    expect(await order(todo.id)).toEqual(['E2E M3', 'E2E M2', 'E2E M0']);
    const finalPositions = (await listTasksApi(a.page, board.id)).filter((t) => t.statusId === todo.id).map((t) => t.position);
    expect([...finalPositions].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))).toEqual(finalPositions);
    expect(Math.max(...finalPositions.map((p) => p.length)), 'chave cresceu sem rebalancear').toBeLessThanOrEqual(64);
    await a.context.close();
  });

  test('PATCH: ausente mantém, null limpa, versão desatualizada dá 409 task.version_conflict', async ({ browser }) => {
    const { a, board } = await setup(browser, 'patch');
    type Task = TaskSummary & { description: string | null; dueDate: string | null; assignee: { id: string } | null };
    const me = (await (await a.page.request.get('/api/me')).json()) as { id: string };
    const created = await expectJson<Task>(
      await apiWrite(a.page, 'POST', `/api/boards/${board.id}/tasks`, {
        title: 'E2E patch',
        description: 'texto',
        dueDate: '2030-01-31',
        assigneeId: me.id,
        priority: 'HIGH',
      }),
      201,
    );

    // Só o título: o resto fica.
    const renamed = await expectJson<Task>(
      await apiWrite(a.page, 'PATCH', `/api/tasks/${created.id}`, { title: 'E2E patch 2', version: created.version }),
      200,
    );
    expect(renamed).toMatchObject({ title: 'E2E patch 2', description: 'texto', dueDate: '2030-01-31', priority: 'HIGH' });
    expect(renamed.assignee?.id).toBe(me.id);

    // null limpa.
    const cleared = await expectJson<Task>(
      await apiWrite(a.page, 'PATCH', `/api/tasks/${created.id}`, {
        description: null,
        dueDate: null,
        assigneeId: null,
        version: renamed.version,
      }),
      200,
    );
    expect(cleared).toMatchObject({ title: 'E2E patch 2', description: null, dueDate: null, priority: 'HIGH' });
    expect(cleared.assignee ?? null).toBeNull();

    // Versão antiga → 409.
    await expectProblem(
      await apiWrite(a.page, 'PATCH', `/api/tasks/${created.id}`, { title: 'atrasado', version: created.version }),
      409,
      'task.version_conflict',
    );
    await a.context.close();
  });

  test('filtros: OU dentro do mesmo filtro, E entre filtros diferentes', async ({ browser }) => {
    const { a, board } = await setup(browser, 'filters');
    const me = (await (await a.page.request.get('/api/me')).json()) as { id: string };
    const todo = statusByCategory(board, 'TODO');
    const doing = statusByCategory(board, 'IN_PROGRESS');
    await createTaskApi(a.page, board.id, { title: 'E2E alpha', priority: 'HIGH', statusId: todo.id });
    await createTaskApi(a.page, board.id, { title: 'E2E beta', priority: 'URGENT', statusId: doing.id, description: 'contém ALPHA' });
    await createTaskApi(a.page, board.id, { title: 'E2E gama', priority: 'LOW', statusId: todo.id });
    await expectJson(
      await apiWrite(a.page, 'POST', `/api/boards/${board.id}/tasks`, { title: 'E2E delta', priority: 'HIGH', assigneeId: me.id }),
      201,
    );
    const titles = async (q: string) => (await listTasksApi(a.page, board.id, q)).map((t) => t.title).sort();

    expect(await titles('?priority=HIGH&priority=URGENT')).toEqual(['E2E alpha', 'E2E beta', 'E2E delta']);
    expect(await titles(`?priority=HIGH&status=${todo.id}`)).toEqual(['E2E alpha', 'E2E delta']);
    expect(await titles(`?status=${todo.id}&status=${doing.id}&priority=URGENT`)).toEqual(['E2E beta']);
    expect(await titles('?q=alpha')).toEqual(['E2E alpha', 'E2E beta']);
    expect(await titles('?q=alpha&priority=URGENT')).toEqual(['E2E beta']);
    expect(await titles('?assignee=me')).toEqual(['E2E delta']);
    expect(await titles('?assignee=none&priority=HIGH')).toEqual(['E2E alpha']);

    // dueBy (decisão do coordenador): inclusivo, e tarefas sem prazo ficam de fora.
    await createTaskApi(a.page, board.id, { title: 'E2E prazo dia 10', dueDate: '2030-01-10' });
    await createTaskApi(a.page, board.id, { title: 'E2E prazo dia 11', dueDate: '2030-01-11' });
    expect(await titles('?dueBy=2030-01-10')).toEqual(['E2E prazo dia 10']);
    expect(await titles('?dueBy=2030-01-11')).toEqual(['E2E prazo dia 10', 'E2E prazo dia 11']);
    expect(await titles('?dueBy=2030-01-09')).toEqual([]);
    await a.context.close();
  });

  test('exclusão: MEMBER não apaga quadro nem tarefa alheia; criador apaga a própria', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'perms');
    const m = await newActor(browser, 'perms-member');
    await joinTeam(a, m, team.id, 'MEMBER');

    const ownersTask = await createTaskApi(a.page, board.id, { title: 'E2E do dono' });
    const membersTask = await createTaskApi(m.page, board.id, { title: 'E2E do membro' });

    await expectProblem(await apiWrite(m.page, 'DELETE', `/api/boards/${board.id}`), 403, 'auth.forbidden');
    await expectProblem(await apiWrite(m.page, 'DELETE', `/api/tasks/${ownersTask.id}`), 403, 'auth.forbidden');
    expect((await apiWrite(m.page, 'DELETE', `/api/tasks/${membersTask.id}`)).status()).toBe(204);
    // OWNER apaga tarefa de qualquer um e o quadro.
    const another = await createTaskApi(m.page, board.id, { title: 'E2E do membro 2' });
    expect((await apiWrite(a.page, 'DELETE', `/api/tasks/${another.id}`)).status()).toBe(204);
    expect((await apiWrite(a.page, 'DELETE', `/api/boards/${board.id}`)).status()).toBe(204);
    await expectProblem(await a.page.request.get(`/api/tasks/${ownersTask.id}`), 404);

    await a.context.close();
    await m.context.close();
  });

  test('último status do quadro não pode ser apagado (409 board.last_status)', async ({ browser }) => {
    const { a, board } = await setup(browser, 'laststatus');
    const [s1, s2, s3] = board.statuses;
    expect((await apiWrite(a.page, 'DELETE', `/api/statuses/${s1!.id}`)).status()).toBe(204);
    expect((await apiWrite(a.page, 'DELETE', `/api/statuses/${s2!.id}`)).status()).toBe(204);
    await expectProblem(await apiWrite(a.page, 'DELETE', `/api/statuses/${s3!.id}`), 409, 'board.last_status');
    await expectProblem(
      await apiWrite(a.page, 'PUT', `/api/boards/${board.id}/status-order`, { statusIds: [s3!.id, s1!.id] }),
      400,
      'status.order_mismatch',
    );
    await a.context.close();
  });
});

async function confirmIfAsked(page: Page): Promise<void> {
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  const appeared = await dialog
    .first()
    .waitFor({ state: 'visible', timeout: 1500 })
    .then(() => true)
    .catch(() => false);
  if (appeared) {
    await dialog.first().getByRole('button', { name: /^(excluir|apagar|confirmar|delete|confirm)/i }).click();
  }
}
