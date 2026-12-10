import { expect, request as playwrightRequest, test, type Browser, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, expectNoSeriousA11yViolations } from '../support/a11y';
import { joinTeam, newActor, type Actor } from '../support/actors';
import { apiWrite, expectJson, expectProblem, type Team } from '../support/api';
import {
  STATUS_NAMES,
  card,
  cardTitlesIn,
  column,
  createBoardApi,
  createTaskApi,
  createTeamApi,
  listTasksApi,
  statusByCategory,
  type Board,
} from '../support/boards';
import { addCommentApi, getTaskApi } from '../support/details';
import {
  HOME_RX,
  addDays,
  completeButton,
  createAssignedTaskApi,
  homeApi,
  homeCard,
  myTaskGroups,
} from '../support/home';
import { me } from '../support/hooks';
import { E2E_CONTEXT_OPTIONS } from '../support/locale';
import { deleteMessagesTo } from '../support/mailpit';
import { createAccessTokenApi } from '../support/mcp';
import { createStatusApi, moveThrough } from '../support/progress';
import { waitLive } from '../support/realtime';
import { browserToday, logTimeApi } from '../support/time';

// Fase 10: Início como painel e foco no quadro (docs/03-plano-de-implementacao.md, "Fase 10: contrato e regras").

const usedEmails: string[] = [];

test.afterAll(async () => {
  await deleteMessagesTo(usedEmails);
});

interface Person extends Actor {
  id: string;
}

interface Ctx {
  owner: Person;
  member: Person;
  team: Team;
  board: Board;
  todo: string;
  doing: string;
  done: string;
}

async function person(browser: Browser, label: string): Promise<Person> {
  const actor = await newActor(browser, label, usedEmails);
  return { ...actor, id: (await me(actor.page)).id };
}

async function setup(browser: Browser, label: string): Promise<Ctx> {
  const owner = await person(browser, label);
  const team = await createTeamApi(owner.page, `E2E ${label} ${Date.now()}`);
  const board = await createBoardApi(owner.page, team.id, `E2E Quadro ${label}`);
  const member = await person(browser, `${label}-b`);
  await joinTeam(owner, member, team.id);
  return {
    owner,
    member,
    team,
    board,
    todo: statusByCategory(board, 'TODO').id,
    doing: statusByCategory(board, 'IN_PROGRESS').id,
    done: statusByCategory(board, 'DONE').id,
  };
}

async function closeAll(...actors: Actor[]): Promise<void> {
  for (const actor of actors) await actor.context.close();
}

/** Conta os POST /move a partir de agora. */
function countMoves(page: Page): () => number {
  let moves = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/api\/tasks\/[^/]+\/move$/.test(r.url())) moves++;
  });
  return () => moves;
}

// =====================================================================
// Início
// =====================================================================

test.describe('Início (fase 10)', () => {
  test('Minhas tarefas: filtros, status de cada uma e a aba das sem responsável', async ({ browser }) => {
    const { owner, member, team, board, todo, doing, done } = await setup(browser, 'filtros');
    const page = owner.page;
    const today = await browserToday(page);
    const mine = (title: string, statusId: string, dueDate?: string) =>
      createAssignedTaskApi(page, board.id, owner.id, { title, statusId, dueDate });
    await mine('E2E F vencida', doing, addDays(today, -2));
    await mine('E2E F andando', doing);
    await mine('E2E F parada', todo);
    await createTaskApi(page, board.id, { title: 'E2E F solta', statusId: doing });
    await createTaskApi(page, board.id, { title: 'E2E F solta 2', statusId: todo });
    await createTaskApi(page, board.id, { title: 'E2E F solta pronta', statusId: done });
    await createTaskApi(member.page, board.id, { title: 'E2E F solta de outro', statusId: todo });

    await page.goto(`/teams/${team.id}`);
    const tasks = homeCard(page, HOME_RX.myTasks);
    expect(await myTaskGroups(tasks)).toEqual([
      ['Atrasadas', ['E2E F vencida']],
      ['Em andamento', ['E2E F andando']],
      ['A fazer', ['E2E F parada']],
    ]);
    // O status aparece; o nome do quadro não, porque há um só.
    const row = tasks.getByRole('listitem').filter({ hasText: 'E2E F andando' });
    await expect(row).toContainText('Em andamento');
    await expect(row).not.toContainText(board.name);

    // Filtros.
    const filter = (name: string) => tasks.getByRole('button', { name, exact: true });
    await filter('Em andamento 2').click();
    await expect(filter('Em andamento 2')).toHaveAttribute('aria-pressed', 'true');
    expect((await myTaskGroups(tasks)).map(([, titles]) => titles)).toEqual([
      ['E2E F vencida'],
      ['E2E F andando'],
    ]);
    // Um filtro que esvazia volta para Minhas.
    await filter('Atrasadas 1').click();
    await completeButton(tasks, 'E2E F vencida').click();
    await expect(filter('Minhas 2')).toHaveAttribute('aria-pressed', 'true');
    await expect(filter('Atrasadas 1')).toHaveCount(0);

    // Sem responsável: as abertas da equipe, de quem quer que tenha criado. Atribuir a mim passa para Minhas.
    await filter('Sem responsável 3').click();
    const loose = tasks.getByRole('list', { name: 'Sem responsável' }).getByRole('listitem');
    await expect(loose).toHaveCount(3);
    await expect(loose.filter({ hasText: 'E2E F solta de outro' })).toBeVisible();
    await expect(completeButton(tasks, 'E2E F andando')).toHaveCount(0);
    await expectNoSeriousA11yViolations(page, 'Início, sem responsável');
    await tasks.getByRole('button', { name: /^Atribuir a mim #\d+ E2E F solta$/ }).click();
    await expect(filter('Minhas 3')).toBeVisible();
    await expect(loose).toHaveCount(2);
    expect((await homeApi(page, team.id)).unassignedTasks.count).toBe(2);
    // A última atribuída some com a aba.
    for (const title of ['E2E F solta 2', 'E2E F solta de outro']) {
      await tasks.getByRole('button', { name: new RegExp(`^Atribuir a mim #\\d+ ${title}$`) }).click();
    }
    await expect(filter('Minhas 5')).toHaveAttribute('aria-pressed', 'true');
    await expect(tasks.getByRole('button', { name: /^Sem responsável/ })).toHaveCount(0);

    await expectNoSeriousA11yViolations(page, 'Início, minhas tarefas');
    await page.setViewportSize({ width: 360, height: 800 });
    await expectNoHorizontalScroll(page, 'Início, minhas tarefas');
    await closeAll(owner, member);
  });

  test('Minhas tarefas: grupos de todos os quadros, concluir (um clique só, mesmo com duplo), desfazer e erro', async ({
    browser,
  }) => {
    const { owner, member, team, board, todo, doing, done } = await setup(browser, 'inicio');
    const page = owner.page;
    const today = await browserToday(page);
    const board2 = await createBoardApi(page, team.id, 'E2E Segundo inicio');
    const doing2 = statusByCategory(board2, 'IN_PROGRESS').id;
    const mine = (boardId: string, title: string, statusId: string, dueDate?: string) =>
      createAssignedTaskApi(page, boardId, owner.id, { title, statusId, dueDate });

    await mine(board.id, 'E2E sem prazo', todo);
    await mine(board.id, 'E2E longe', todo, addDays(today, 8));
    await mine(board2.id, 'E2E andando', doing2);
    await mine(board.id, 'E2E no sétimo dia', todo, addDays(today, 7));
    await mine(board.id, 'E2E para hoje', doing, today);
    const late = await mine(board.id, 'E2E vencida', doing, addDays(today, -1));
    await mine(board.id, 'E2E pronta', done, addDays(today, -1));
    await createAssignedTaskApi(page, board.id, member.id, { title: 'E2E de outra pessoa' });

    await page.goto(`/teams/${team.id}`);
    await expect(page.getByRole('heading', { level: 1, name: `Olá, ${owner.user.name.split(' ')[0]}` })).toBeVisible();
    const tasks = homeCard(page, HOME_RX.myTasks);
    await expect(tasks.getByRole('listitem')).toHaveCount(6);
    expect(await myTaskGroups(tasks)).toEqual([
      ['Atrasadas', ['E2E vencida']],
      ['Hoje', ['E2E para hoje']],
      ['Próximos 7 dias', ['E2E no sétimo dia']],
      ['Em andamento', ['E2E andando']],
      ['A fazer', ['E2E longe', 'E2E sem prazo']], // com prazo antes de sem prazo
    ]);
    await expect(tasks.getByRole('listitem').filter({ hasText: 'E2E vencida' })).toContainText('atrasada há 1 dia');

    // Concluir com duplo clique: um movimento só, e a tarefa vai para o status finalizado.
    const moves = countMoves(page);
    await completeButton(tasks, 'E2E vencida').dblclick();
    await expect(tasks.getByRole('status')).toContainText(`Tarefa #${late.number} finalizada`);
    await expect(tasks.getByRole('listitem')).toHaveCount(5);
    expect(moves()).toBe(1);
    expect((await getTaskApi(page, late.id)).statusId).toBe(done);

    // Desfazer: volta ao status de antes e ao grupo de antes.
    await tasks.getByRole('button', { name: HOME_RX.undo }).click();
    await expect(tasks.getByRole('listitem').filter({ hasText: 'E2E vencida' })).toBeVisible();
    await expect(tasks.getByRole('button', { name: HOME_RX.undo })).toHaveCount(0);
    expect((await getTaskApi(page, late.id)).statusId).toBe(doing);
    expect((await myTaskGroups(tasks))[0]).toEqual(['Atrasadas', ['E2E vencida']]);

    // Erro ao concluir: avisa e a tarefa continua na lista.
    await page.route('**/api/tasks/*/move', (route) => route.abort());
    await completeButton(tasks, 'E2E para hoje').click();
    await expect(tasks.getByRole('alert')).toBeVisible();
    await expect(completeButton(tasks, 'E2E para hoje')).toBeEnabled();
    await expect(tasks.getByRole('listitem')).toHaveCount(6);
    await page.unroute('**/api/tasks/*/move');

    // Membro: só as dele.
    await member.page.goto(`/teams/${team.id}`);
    expect((await homeApi(member.page, team.id)).myTasks.tasks.map((t) => t.taskTitle)).toEqual(['E2E de outra pessoa']);
    await expect(homeCard(member.page, HOME_RX.myTasks).getByRole('listitem')).toHaveText([/E2E de outra pessoa/]);

    await closeAll(owner, member);
  });

  test('números da equipe, quadros, atividade (sem texto do comentário nem horas) e nova tarefa', async ({
    browser,
  }) => {
    const { owner, member, team, board, todo, doing, done } = await setup(browser, 'painel');
    const page = owner.page;
    const main = page.getByRole('main');

    // Equipe nova: estados vazios, sem "undefined" nem números errados.
    await page.goto(`/teams/${team.id}`);
    await expect(homeCard(page, HOME_RX.myTasks)).toContainText('Nenhuma tarefa pendente.');
    await expect(homeCard(page, HOME_RX.activity)).toContainText('Nenhuma atividade.');
    await expect(homeCard(page, HOME_RX.boards)).toContainText('Sem tarefas');

    const a = await createTaskApi(page, board.id, { title: 'E2E A' });
    await createTaskApi(page, board.id, { title: 'E2E B', statusId: doing });
    const c = await createTaskApi(page, board.id, { title: 'E2E C' });
    await moveThrough(page, c.id, doing, done);
    await addCommentApi(member.page, a.id, 'segredo do comentário');
    await logTimeApi(member.page, a.id, 137, await browserToday(page));

    await page.reload();
    const numbers = main.getByRole('link').filter({ hasText: /em aberto|requerem atenção|entregues na semana/i });
    await expect(numbers).toHaveText([/^2\s*Em aberto$/, /^2\s*Requerem atenção$/, /^1\s*Entregues na semana$/]);

    const boards = homeCard(page, HOME_RX.boards);
    await expect(boards.getByRole('listitem')).toContainText('1 finalizada · 1 em andamento · 1 a fazer');
    await expect(boards.getByRole('link', { name: new RegExp(board.name) })).toHaveAttribute('href', `/teams/${team.id}/boards/${board.id}`);

    // Atividade: a mais nova primeiro; dois movimentos seguidos viram um; nada de texto nem de tempo.
    const activity = homeCard(page, HOME_RX.activity);
    await expect(activity.getByRole('listitem')).toHaveText([
      /#1 E2E A.*comentou/,
      /#3 E2E C.*Você moveu de A fazer para Concluído/,
      /#3 E2E C.*Você criou/,
      /#2 E2E B.*Você criou/,
      /#1 E2E A.*Você criou/,
    ]);
    const raw = await (await page.request.get(`/api/teams/${team.id}/home`)).text();
    expect(raw).not.toContain('segredo do comentário');
    expect(raw).not.toContain('time_entry');
    expect(raw).not.toMatch(/:137\b/); // como valor: solto, aparece por acaso dentro dos ids

    // Nova tarefa com um quadro: abre o formulário direto. Depois de salvar, os números mudam sem recarregar.
    const createTask = async (title: string) => {
      const dialog = page.getByRole('dialog', { name: HOME_RX.newTask });
      await dialog.getByRole('textbox', { name: HOME_RX.taskTitle }).fill(title);
      await dialog.getByRole('button', { name: HOME_RX.createTask }).click();
      await expect(dialog).toHaveCount(0);
    };
    await main.getByRole('button', { name: HOME_RX.newTask }).click();
    await createTask('E2E do início');
    await expect(boards.getByRole('listitem')).toContainText('2 a fazer');
    await expect(numbers.first()).toHaveText(/^3\s*Em aberto$/);
    expect((await listTasksApi(page, board.id)).find((t) => t.title === 'E2E do início')?.statusId).toBe(todo);

    // Com dois quadros, pergunta em qual.
    const board2 = await createBoardApi(page, team.id, 'E2E Outro painel');
    await page.reload();
    await main.getByRole('button', { name: HOME_RX.newTask }).click();
    await page.getByRole('menuitem', { name: board2.name }).click();
    await createTask('E2E no outro');
    await expect.poll(async () => (await listTasksApi(page, board2.id)).map((t) => t.title)).toEqual(['E2E no outro']);

    await closeAll(owner, member);
  });

  test('concluir duas em seguida: se a primeira falha, ela continua na lista, utilizável, e o erro aparece', async ({ browser }) => {
    const { owner, member, team, board } = await setup(browser, 'duas');
    const page = owner.page;
    const first = await createAssignedTaskApi(page, board.id, owner.id, { title: 'E2E primeira' });
    await createAssignedTaskApi(page, board.id, owner.id, { title: 'E2E segunda' });
    await page.goto(`/teams/${team.id}`);
    const tasks = homeCard(page, HOME_RX.myTasks);
    await page.route('**/api/tasks/*/move', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      return route.request().url().includes(first.id) ? route.abort() : route.continue();
    });
    await completeButton(tasks, 'E2E primeira').click();
    await completeButton(tasks, 'E2E segunda').click();
    await expect(tasks.getByRole('status')).toContainText('finalizada');
    await expect(tasks.getByRole('alert')).toBeVisible();
    await expect(completeButton(tasks, 'E2E primeira')).toBeEnabled();
    await expect(tasks.getByRole('listitem').filter({ hasText: 'E2E primeira' })).toHaveCSS('opacity', '1');
    await closeAll(owner, member);
  });

  test('nome da equipe: muda num diálogo, que fecha ao salvar; membro comum não vê o botão', async ({ browser }) => {
    const { owner, member, team } = await setup(browser, 'renomear');
    const main = owner.page.getByRole('main');
    const button = /^(renomear equipe|rename team)$/i;
    await owner.page.goto(`/teams/${team.id}`);
    await main.getByRole('button', { name: button }).click();
    const dialog = owner.page.getByRole('dialog');
    const newName = `E2E renomeada ${Date.now()}`;
    await dialog.getByRole('textbox').fill(newName);
    await dialog.getByRole('button', { name: /^(salvar|save)$/i }).click();
    await expect(dialog).toHaveCount(0);
    await expect(main.getByText(newName, { exact: true })).toBeVisible();

    await member.page.goto(`/teams/${team.id}`);
    await expect(member.page.getByRole('main').getByText(newName, { exact: true })).toBeVisible();
    await expect(member.page.getByRole('main').getByRole('button', { name: button })).toHaveCount(0);
    await closeAll(owner, member);
  });

  test('isolamento: outra equipe recebe 404, quem saiu também, e o token pessoal 403', async ({ browser, baseURL }) => {
    const { owner, member, team } = await setup(browser, 'inicio-isolado');
    const outsider = await person(browser, 'inicio-fora');
    await expectProblem(await outsider.page.request.get(`/api/teams/${team.id}/home`), 404);
    await outsider.page.goto(`/teams/${team.id}`);
    await expect(outsider.page.getByRole('heading', { name: 'Equipe não encontrada' })).toBeVisible();

    expect((await apiWrite(owner.page, 'DELETE', `/api/teams/${team.id}/members/${member.id}`)).status()).toBe(204);
    await expectProblem(await member.page.request.get(`/api/teams/${team.id}/home`), 404);

    const { token } = await createAccessTokenApi(owner.page, 'E2E inicio');
    const http = await playwrightRequest.newContext({
      baseURL: baseURL!,
      extraHTTPHeaders: { ...E2E_CONTEXT_OPTIONS.extraHTTPHeaders, Authorization: `Bearer ${token}` },
    });
    await expectProblem(await http.get(`/api/teams/${team.id}/home`), 403, 'auth.token_scope');
    await http.dispose();

    await closeAll(owner, member, outsider);
  });

  test('acessibilidade e 360px: Início e quadro com "Minhas tarefas", sem violação e sem rolagem horizontal', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { owner, member, team, board, todo, done } = await setup(browser, 'inicio-a11y');
    const page = owner.page;
    const today = await browserToday(page);
    const long = `E2E${'palavra'.repeat(24)}`;
    await createAssignedTaskApi(page, board.id, owner.id, { title: long, statusId: todo, dueDate: addDays(today, -400) });
    await createAssignedTaskApi(page, board.id, owner.id, { title: 'E2E curta', statusId: todo, dueDate: today });
    await createAssignedTaskApi(page, board.id, owner.id, { title: 'E2E feita', statusId: done });
    await createBoardApi(page, team.id, 'Quadro'.repeat(16));

    for (const [name, viewport] of [
      ['desktop', { width: 1280, height: 800 }],
      ['celular 360px', { width: 360, height: 740 }],
    ] as const) {
      await page.setViewportSize(viewport);
      await page.goto(`/teams/${team.id}`);
      await expect(homeCard(page, HOME_RX.myTasks).getByRole('listitem')).toHaveCount(2);
      await expect(homeCard(page, HOME_RX.activity).getByRole('listitem').first()).toBeVisible();
      await expectNoSeriousA11yViolations(page, `Início (${name})`);
      await expectNoHorizontalScroll(page, `Início (${name})`);
      // O excesso pode estar cortado em vez de rolar: nenhum cartão pode passar da tela.
      const clipped = await page.getByRole('main').evaluate((m) =>
        [...m.querySelectorAll('a, p, h3, span')]
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
          .map((el) => el.textContent!.slice(0, 40)),
      );
      expect.soft(clipped, `conteúdo cortado no Início (${name})`).toEqual([]);

      await page.goto(`/teams/${team.id}/boards/${board.id}?mine=1`);
      await expect(card(column(page, STATUS_NAMES.TODO), 'E2E curta')).toBeVisible();
      await expectNoSeriousA11yViolations(page, `quadro com Minhas tarefas (${name})`);
      await expectNoHorizontalScroll(page, `quadro com Minhas tarefas (${name})`);
    }

    await closeAll(owner, member);
  });
});

// =====================================================================
// Quadro
// =====================================================================

/** Arrasta pelo mouse e solta na metade de cima (`top`) ou de baixo do alvo. */
async function dropOn(page: Page, source: Locator, target: Locator, half: 'top' | 'bottom'): Promise<void> {
  await source.scrollIntoViewIfNeeded();
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  const x = to.x + to.width / 2;
  const y = half === 'top' ? to.y + 4 : to.y + to.height - 4;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 4 });
  await page.mouse.move(x, y, { steps: 25 });
  await page.mouse.move(x, y + (half === 'top' ? -2 : 2), { steps: 2 });
  await page.waitForTimeout(250); // deixa a prévia do sortable assentar, como quem mira antes de soltar
  const moved = page.waitForResponse((r) => /\/api\/tasks\/[^/]+\/move$/.test(r.url()));
  await page.mouse.up();
  expect((await moved).status()).toBe(200);
}

async function titlesIn(page: Page, boardId: string, statusId: string): Promise<string[]> {
  return (await listTasksApi(page, boardId)).filter((t) => t.statusId === statusId).map((t) => t.title);
}

test.describe('quadro (fase 10)', () => {
  test('"Minhas tarefas" esconde as dos outros sem desligar o arraste, e a ordem completa fica certa', async ({ browser }) => {
    test.setTimeout(60_000);
    const { owner, member, team, board, todo, doing } = await setup(browser, 'minhas');
    const page = owner.page;
    const make = (title: string, who: Person, statusId: string) =>
      createAssignedTaskApi(page, board.id, who.id, { title, statusId });
    // As tarefas alheias ficam entre as minhas.
    for (const [title, who] of [['M1', owner], ['X1', member], ['M2', owner], ['X2', member], ['M3', owner]] as const) {
      await make(title, who, todo);
    }
    for (const [title, who] of [['Y1', member], ['N1', owner], ['Y2', member], ['N2', owner], ['Y3', member]] as const) {
      await make(title, who, doing);
    }

    await page.goto(`/teams/${team.id}/boards/${board.id}`);
    await waitLive(page);
    const toggle = page.getByRole('button', { name: HOME_RX.myTasks });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/mine=1/);
    await page.reload();
    await waitLive(page);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    const todoCol = column(page, STATUS_NAMES.TODO);
    const doingCol = column(page, STATUS_NAMES.IN_PROGRESS);
    const all = ['M1', 'M2', 'M3', 'N1', 'N2', 'X1', 'X2', 'Y1', 'Y2', 'Y3'];
    await expect.poll(() => cardTitlesIn(page, STATUS_NAMES.TODO, all)).toEqual(['M1', 'M2', 'M3']);
    await expect(page.getByText(/limpe os filtros para reordenar/i)).toHaveCount(0);

    // Mesma coluna, para o topo: fica logo antes da minha primeira, e as alheias não mudam de lugar entre si.
    await dropOn(page, card(todoCol, 'M3'), card(todoCol, 'M1'), 'top');
    await expect.poll(() => titlesIn(page, board.id, todo)).toEqual(['M3', 'M1', 'X1', 'M2', 'X2']);
    await expect.poll(() => cardTitlesIn(page, STATUS_NAMES.TODO, all)).toEqual(['M3', 'M1', 'M2']);

    // Mesma coluna, para baixo: logo depois da minha, sem pular a alheia que vem em seguida.
    await dropOn(page, card(todoCol, 'M3'), card(todoCol, 'M2'), 'bottom');
    await expect.poll(() => titlesIn(page, board.id, todo)).toEqual(['M1', 'X1', 'M2', 'M3', 'X2']);

    // Outra coluna, entre N1 e N2: logo depois de N1, antes da alheia Y2.
    await dropOn(page, card(todoCol, 'M1'), card(doingCol, 'N2'), 'top');
    await expect.poll(() => titlesIn(page, board.id, doing)).toEqual(['Y1', 'N1', 'M1', 'Y2', 'N2', 'Y3']);
    await expect.poll(() => titlesIn(page, board.id, todo)).toEqual(['X1', 'M2', 'M3', 'X2']);

    // Outra coluna, no topo: antes da minha primeira, mas depois da alheia Y1.
    await dropOn(page, card(todoCol, 'M2'), card(doingCol, 'N1'), 'top');
    await expect.poll(() => titlesIn(page, board.id, doing)).toEqual(['Y1', 'M2', 'N1', 'M1', 'Y2', 'N2', 'Y3']);

    // Sem o filtro, a tela mostra a ordem completa.
    await toggle.click();
    await expect(page).not.toHaveURL(/mine=/);
    await expect.poll(() => cardTitlesIn(page, STATUS_NAMES.IN_PROGRESS, all)).toEqual(['Y1', 'M2', 'N1', 'M1', 'Y2', 'N2', 'Y3']);

    await closeAll(owner, member);
  });

  test('"Minhas tarefas": soltar o card no vazio da própria coluna não passa por cima das escondidas', async ({ browser }) => {
    const { owner, member, team, board, todo } = await setup(browser, 'vazio');
    const page = owner.page;
    await createAssignedTaskApi(page, board.id, owner.id, { title: 'M1', statusId: todo });
    for (const title of ['X1', 'X2']) await createAssignedTaskApi(page, board.id, member.id, { title, statusId: todo });
    await page.goto(`/teams/${team.id}/boards/${board.id}?mine=1`);
    await waitLive(page);

    // M1 é a única visível: pega e solta um pouco abaixo, sem mudar nada na tela.
    const box = (await card(column(page, STATUS_NAMES.TODO), 'M1').boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 60, { steps: 15 });
    await page.waitForTimeout(250);
    await page.mouse.up();
    await page.waitForTimeout(1_000); // dá tempo de um movimento indevido chegar à API
    expect(await titlesIn(page, board.id, todo)).toEqual(['M1', 'X1', 'X2']);
    await closeAll(owner, member);
  });

  test('finalizadas há mais de 14 dias ficam recolhidas, e arrastar para a coluna respeita as escondidas', async ({ browser }) => {
    const { owner, member, team, board, doing, done } = await setup(browser, 'antigas');
    const page = owner.page;
    for (const title of ['D1', 'D2', 'D3']) await createTaskApi(page, board.id, { title, statusId: done });
    const moving = await createTaskApi(page, board.id, { title: 'T', statusId: doing });

    // A API não deixa envelhecer uma tarefa: envelhece D1 e D3 só na resposta que a tela lê.
    const old = new Date(Date.now() - 15 * 86_400_000).toISOString();
    await page.route(`**/api/boards/${board.id}/tasks*`, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const tasks = (await response.json()) as { title: string; updatedAt: string }[];
      await route.fulfill({ response, json: tasks.map((t) => (['D1', 'D3'].includes(t.title) ? { ...t, updatedAt: old } : t)) });
    });

    await page.goto(`/teams/${team.id}/boards/${board.id}`);
    await waitLive(page);
    const doneCol = column(page, STATUS_NAMES.DONE);
    await expect.poll(() => cardTitlesIn(page, STATUS_NAMES.DONE, ['D1', 'D2', 'D3'])).toEqual(['D2']);
    const show = doneCol.getByRole('button', { name: /^exibir 2 finalizadas há mais de 14 dias$/i });
    await expect(show).toBeVisible();

    await dropOn(page, card(column(page, STATUS_NAMES.IN_PROGRESS), 'T'), card(doneCol, 'D2'), 'top');
    await expect.poll(() => titlesIn(page, board.id, done)).toEqual(['D1', 'T', 'D2', 'D3']);
    expect((await getTaskApi(page, moving.id)).statusId).toBe(done);

    await show.click();
    await expect.poll(() => cardTitlesIn(page, STATUS_NAMES.DONE, ['D1', 'T', 'D2', 'D3'])).toEqual(['D1', 'T', 'D2', 'D3']);
    await doneCol.getByRole('button', { name: /^ocultar finalizadas há mais de 14 dias$/i }).click();
    await expect.poll(() => cardTitlesIn(page, STATUS_NAMES.DONE, ['D1', 'T', 'D2', 'D3'])).toEqual(['T', 'D2']);

    await closeAll(owner, member);
  });

  test('concluir vai para o status que conta como entrega, e a prioridade Média não aparece no card', async ({ browser }) => {
    const { owner, member, team, board, todo, done } = await setup(browser, 'destino');
    const page = owner.page;
    // Cancelado vem antes de Concluído, mas não conta como entrega.
    const canceled = await createStatusApi(page, board.id, { name: 'Cancelado', category: 'DONE', countsAsDelivery: false });
    const order = [todo, canceled.id, statusByCategory(board, 'IN_PROGRESS').id, done];
    await expectJson(await apiWrite(page, 'PUT', `/api/boards/${board.id}/status-order`, { statusIds: order }), 200);
    const task = await createAssignedTaskApi(page, board.id, owner.id, { title: 'E2E média', statusId: todo });
    await createTaskApi(page, board.id, { title: 'E2E alta', statusId: todo, priority: 'HIGH' });

    await page.goto(`/teams/${team.id}/boards/${board.id}`);
    const articles = column(page, STATUS_NAMES.TODO).getByRole('article');
    await expect(articles.filter({ hasText: 'E2E alta' })).toContainText(/alta$|alta/i);
    await expect(articles.filter({ hasText: 'E2E média' }).getByText(/^média$/i)).toHaveCount(0);

    await page.goto(`/teams/${team.id}`);
    await completeButton(homeCard(page, HOME_RX.myTasks), 'E2E média').click();
    await expect.poll(async () => (await getTaskApi(page, task.id)).statusId).toBe(done);

    await closeAll(owner, member);
  });
});
