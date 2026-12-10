import { readFileSync } from 'node:fs';
import { expect, request as playwrightRequest, test, type Browser } from '@playwright/test';
import { expectNoHorizontalScroll, expectNoSeriousA11yViolations } from '../support/a11y';
import { joinTeam, newActor, type Actor } from '../support/actors';
import { apiWrite, expectJson, expectProblem, type Team } from '../support/api';
import { createBoardApi, createTaskApi, createTeamApi, type Board, type TaskSummary } from '../support/boards';
import { createSubtaskApi, getTaskApi, historyApi, openHistoryTab, taskPanel, waitForApi } from '../support/details';
import { me } from '../support/hooks';
import { E2E_CONTEXT_OPTIONS } from '../support/locale';
import { deleteMessagesTo } from '../support/mailpit';
import { connectMcp, createAccessTokenApi } from '../support/mcp';
import { LIVE_TIMEOUT, waitLive } from '../support/realtime';
import {
  TIME_RX,
  browserToday,
  chooseOption,
  getReport,
  logTimeApi,
  postTime,
  quickAdd,
  reportApi,
  summaryCard,
  taskTimeApi,
  timeItems,
  timeSection,
} from '../support/time';

// Fase 8: tempo gasto e relatórios (docs/03-plano-de-implementacao.md, "Fase 8: contrato e regras").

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
  task: TaskSummary;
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
  const task = await createTaskApi(owner.page, board.id, { title: 'E2E Trocar o banner' });
  return { owner, member, team, board, task };
}

async function closeAll(...actors: Actor[]): Promise<void> {
  for (const actor of actors) await actor.context.close();
}

function taskUrl(ctx: Ctx, taskId = ctx.task.id): string {
  return `/teams/${ctx.team.id}/boards/${ctx.board.id}?task=${taskId}`;
}

// =====================================================================
// Tarefa
// =====================================================================

test.describe('tempo gasto na tarefa (fase 8)', () => {
  test('registra com "1h 30m" e com atalho, edita e apaga o próprio; o de outro só o dono apaga; histórico e aviso ao excluir', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const ctx = await setup(browser, 'tempo-tela');
    const { owner, member, board, task } = ctx;
    const page = owner.page;
    const sub = await createSubtaskApi(page, board.id, task.id, { title: 'E2E Separar fotos' });
    await logTimeApi(member.page, sub.id, 45, '2024-03-10');
    await logTimeApi(member.page, task.id, 120, '2024-03-10', 'Do membro');

    await page.goto(taskUrl(ctx));
    const panel = taskPanel(page);
    const section = timeSection(panel);
    await expect(timeItems(section)).toHaveCount(1);
    await expect(section).toContainText('2h 45m');

    // Número sem unidade é recusado, com dica e sem chamar a API.
    const duration = section.getByLabel(TIME_RX.duration).first();
    await duration.fill('90');
    await section.getByRole('button', { name: TIME_RX.submit }).click();
    await expect(section.getByRole('alert')).toHaveText(TIME_RX.missingUnit);

    // "1h 30m" com observação.
    await duration.fill('1h 30m');
    await section.getByLabel(TIME_RX.note).first().fill('Recorte das fotos');
    await section.getByRole('button', { name: TIME_RX.submit }).click();
    const own = timeItems(section).filter({ hasText: 'Recorte das fotos' });
    await expect(own).toContainText('1h 30m');
    await expect(own).toContainText(owner.user.name);

    // Atalhos somam: 30m + 15m.
    await quickAdd(section, '30m').click();
    await quickAdd(section, '15m').click();
    await expect(duration).toHaveValue('45m');
    await section.getByRole('button', { name: TIME_RX.submit }).click();
    await expect(timeItems(section)).toHaveCount(3);

    // Total: 2h + 1h30 + 45m desta tarefa, mais 45m da subtarefa (contada uma vez).
    await expect(section).toContainText('5h');
    await expect(section).toContainText('4h 15m nesta tarefa + 45m nas subtarefas');
    const today = await browserToday(page);
    expect(await taskTimeApi(page, task.id)).toMatchObject({
      ownMinutes: 255,
      subtaskMinutes: 45,
      totalMinutes: 300,
      entries: [
        { minutes: 45, workedOn: today, note: null },
        { minutes: 90, workedOn: today, note: 'Recorte das fotos' },
        { minutes: 120, workedOn: '2024-03-10' },
      ],
    });
    expect(await getTaskApi(page, task.id)).toMatchObject({ timeSpentMinutes: 300, version: task.version });

    // Edita o próprio: 1h 30m → 2h.
    await own.getByRole('button', { name: TIME_RX.edit }).click();
    const editing = timeItems(section).filter({ has: page.getByRole('button', { name: TIME_RX.save }) });
    await editing.getByLabel(TIME_RX.duration).fill('2h');
    const patched = waitForApi(page, 'PATCH', /\/api\/time-entries\/[^/]+$/);
    await editing.getByRole('button', { name: TIME_RX.save }).click();
    expect((await patched).status()).toBe(200);
    await expect(own).toContainText('2h');

    // O do membro: o dono apaga, mas não edita.
    const others = timeItems(section).filter({ hasText: 'Do membro' });
    await expect(others.getByRole('button', { name: TIME_RX.edit })).toHaveCount(0);
    await expect(others.getByRole('button', { name: TIME_RX.remove })).toBeVisible();

    // Apaga o próprio registro de 45m.
    await timeItems(section).filter({ hasText: '45m' }).getByRole('button', { name: TIME_RX.remove }).click();
    const confirm = page.getByRole('dialog', { name: TIME_RX.removeDialog });
    await expect(confirm).toContainText('45m');
    await confirm.getByRole('button', { name: TIME_RX.confirmRemove }).click();
    await expect(timeItems(section)).toHaveCount(2);
    await expect(section).toContainText('4h 45m'); // 2h + 2h + 45m da subtarefa

    // Histórico: registrou, alterou e removeu.
    await openHistoryTab(panel);
    const timeline = panel.getByRole('tabpanel');
    await expect(timeline.getByText(/registrou 1h 30m em/)).toBeVisible();
    await expect(timeline.getByText(/registro de tempo de 1h 30m para 2h/)).toBeVisible();
    await expect(timeline.getByText(/removeu um registro de 45m/)).toBeVisible();
    expect((await historyApi(page, task.id)).filter((h) => (h.field as string) === 'time_entry')).toHaveLength(5);

    // Membro comum: edita e apaga o próprio; no do dono, nada.
    await member.page.goto(taskUrl(ctx));
    const memberSection = timeSection(taskPanel(member.page));
    const ownersEntry = timeItems(memberSection).filter({ hasText: 'Recorte das fotos' });
    await expect(ownersEntry).toBeVisible();
    await expect(ownersEntry.getByRole('button')).toHaveCount(0);
    await expect(timeItems(memberSection).filter({ hasText: 'Do membro' }).getByRole('button')).toHaveCount(2);

    // Excluir a tarefa avisa quanto tempo se perde (com o da subtarefa). Cancela.
    await panel.getByRole('button', { name: /^(excluir|excluir tarefa|delete|delete task)$/i }).click();
    const warning = page.getByRole('dialog').filter({ hasText: 'O tempo registrado (4h 45m) também será excluído.' });
    await expect(warning).toBeVisible();
    await warning.getByRole('button', { name: /^(cancelar|cancel)$/i }).click();

    await closeAll(owner, member);
  });

  test('API: validação, conflito 409, permissões e nenhum efeito na versão da tarefa', async ({ browser }) => {
    const ctx = await setup(browser, 'tempo-regras');
    const { owner, member, team, task } = ctx;
    const mine = await logTimeApi(owner.page, task.id, 30, '2024-03-10', '   ');
    expect(mine.note).toBeNull();

    for (const minutes of [0, 1441, 1.5, '30', null]) {
      expect((await postTime(owner.page, task.id, { minutes, workedOn: '2024-03-10' })).status(), `minutes=${minutes}`).toBe(400);
    }
    expect((await postTime(owner.page, task.id, { minutes: 1, workedOn: '2024-03-10', note: 'x'.repeat(501) })).status()).toBe(400);
    const inThreeDays = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    for (const workedOn of ['1999-12-31', inThreeDays, '2024-02-30', 'ontem', null]) {
      await expectProblem(await postTime(owner.page, task.id, { minutes: 1, workedOn }), 400, 'time_entry.invalid_date');
    }

    // Conflito: a segunda gravação com a versão antiga não sobrescreve.
    const url = `/api/time-entries/${mine.id}`;
    await expectJson(await apiWrite(owner.page, 'PATCH', url, { minutes: 40, version: mine.version }), 200);
    await expectProblem(
      await apiWrite(owner.page, 'PATCH', url, { minutes: 50, version: mine.version }),
      409,
      'time_entry.version_conflict',
    );
    expect((await taskTimeApi(owner.page, task.id)).totalMinutes).toBe(40);

    // Membro não mexe no registro do dono; o dono não edita o do membro, mas apaga.
    await expectProblem(await apiWrite(member.page, 'PATCH', url, { minutes: 1, version: 1 }), 403);
    await expectProblem(await apiWrite(member.page, 'DELETE', url), 403);
    const theirs = await logTimeApi(member.page, task.id, 10, '2024-03-10');
    const theirsUrl = `/api/time-entries/${theirs.id}`;
    await expectProblem(await apiWrite(owner.page, 'PATCH', theirsUrl, { minutes: 1, version: theirs.version }), 403);
    expect((await apiWrite(owner.page, 'DELETE', theirsUrl)).status()).toBe(204);

    // Nada disso muda a versão da tarefa.
    expect((await getTaskApi(owner.page, task.id)).version).toBe(task.version);

    // Ex-membro: perde o acesso (404), mas o tempo dele continua contando.
    const kept = await logTimeApi(member.page, task.id, 25, '2024-03-10');
    expect((await apiWrite(owner.page, 'DELETE', `/api/teams/${team.id}/members/${member.id}`)).status()).toBe(204);
    await expectProblem(await apiWrite(member.page, 'DELETE', `/api/time-entries/${kept.id}`), 404);
    await expectProblem(await getReport(member.page, team.id, { from: '2024-03-01', to: '2024-03-31' }), 404);
    const report = await reportApi(owner.page, team.id, { from: '2024-03-01', to: '2024-03-31' });
    expect(report.teamMinutes).toBe(65);
    expect(report.byUser.map((u) => [u.user.id, u.active, u.minutes])).toEqual([
      [owner.id, true, 40],
      [member.id, false, 25],
    ]);

    await closeAll(owner, member);
  });

  test('outra equipe recebe 404 em todas as rotas', async ({ browser }) => {
    const ctx = await setup(browser, 'tempo-isolado');
    const { owner, member, team, board, task } = ctx;
    const entry = await logTimeApi(owner.page, task.id, 30, '2024-03-10');
    const outsider = await person(browser, 'tempo-fora');
    const otherTeam = await createTeamApi(outsider.page, `E2E tempo-fora ${Date.now()}`);
    const period = { from: '2024-03-01', to: '2024-03-31' };
    const p = outsider.page;

    await expectProblem(await p.request.get(`/api/tasks/${task.id}/time-entries`), 404);
    await expectProblem(await postTime(p, task.id, { minutes: 10, workedOn: '2024-03-10' }), 404);
    await expectProblem(await postTime(p, task.id, { minutes: 'x' }), 404); // corpo inválido não revela a tarefa
    await expectProblem(await apiWrite(p, 'PATCH', `/api/time-entries/${entry.id}`, { minutes: 1, version: 0 }), 404);
    await expectProblem(await apiWrite(p, 'DELETE', `/api/time-entries/${entry.id}`), 404);
    await expectProblem(await getReport(p, team.id, period), 404);
    await expectProblem(await getReport(p, team.id, { from: 'x', to: 'y' }), 404);
    // Quadro e pessoa de outra equipe, dentro do próprio relatório.
    await expectProblem(await getReport(p, otherTeam.id, { ...period, boardId: board.id }), 404);
    expect(await reportApi(p, otherTeam.id, { ...period, userId: owner.id })).toMatchObject({
      teamMinutes: 0,
      selectedMinutes: 0,
      byUser: [],
      byTask: [],
    });
    expect((await taskTimeApi(owner.page, task.id)).totalMinutes).toBe(30);

    await closeAll(owner, member, outsider);
  });

  test('tempo real: o registro de um aparece para o outro, na tarefa e na tarefa pai', async ({ browser }) => {
    const ctx = await setup(browser, 'tempo-vivo');
    const { owner, member, board, task } = ctx;
    const sub = await createSubtaskApi(owner.page, board.id, task.id, { title: 'E2E Subtarefa' });
    await owner.page.goto(taskUrl(ctx));
    await waitLive(owner.page);
    const section = timeSection(taskPanel(owner.page));
    await expect(timeItems(section)).toHaveCount(0);

    // O membro registra pela tela dele; o dono vê sem recarregar.
    await member.page.goto(taskUrl(ctx));
    const memberSection = timeSection(taskPanel(member.page));
    await quickAdd(memberSection, '1h').click();
    await memberSection.getByRole('button', { name: TIME_RX.submit }).click();
    await expect(timeItems(section).filter({ hasText: member.user.name })).toContainText('1h', { timeout: LIVE_TIMEOUT });

    // Na subtarefa: o total da tarefa pai, aberta na tela do dono, também muda.
    const entry = await logTimeApi(member.page, sub.id, 20, '2024-03-10');
    await expect(section).toContainText('1h nesta tarefa + 20m nas subtarefas', { timeout: LIVE_TIMEOUT });
    expect((await apiWrite(member.page, 'DELETE', `/api/time-entries/${entry.id}`)).status()).toBe(204);
    await expect(section).not.toContainText('nas subtarefas', { timeout: LIVE_TIMEOUT });

    await closeAll(owner, member);
  });
});

// =====================================================================
// Relatório
// =====================================================================

interface ReportCtx extends Ctx {
  board2: Board;
  sub: TaskSummary;
}

/**
 * Março/2024: membro 4h (banner) + 45m (fórmula, no quadro 2), dono 1h30 (banner) = 6h15.
 * Abril/2024: dono 1h na subtarefa do banner.
 */
async function reportSetup(browser: Browser, label: string): Promise<ReportCtx> {
  const ctx = await setup(browser, label);
  const { owner, member, team, board, task } = ctx;
  const sub = await createSubtaskApi(owner.page, board.id, task.id, { title: 'E2E Separar fotos' });
  const board2 = await createBoardApi(owner.page, team.id, `E2E Segundo ${label}`);
  const formula = await createTaskApi(owner.page, board2.id, { title: '=SOMA(A1);"x"' });
  await logTimeApi(member.page, task.id, 200, '2024-03-10');
  await logTimeApi(member.page, task.id, 40, '2024-03-31');
  await logTimeApi(member.page, formula.id, 45, '2024-03-12');
  await logTimeApi(owner.page, task.id, 90, '2024-03-01');
  await logTimeApi(owner.page, sub.id, 60, '2024-04-01');
  return { ...ctx, board2, sub };
}

const MARCH = { from: '2024-03-01', to: '2024-03-31' };
const MARCH_URL = 'period=custom&from=2024-03-01&to=2024-03-31';

test.describe('relatório de tempo (fase 8)', () => {
  test('OWNER: equipe, pessoas e tarefas, com filtros de período, pessoa e quadro, e o CSV com o conteúdo certo', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const { owner, member, team, board, board2 } = await reportSetup(browser, 'relatorio');
    const page = owner.page;
    const main = page.getByRole('main');

    // Chega pelo menu lateral; o período padrão (este mês) está vazio.
    await page.goto(`/teams/${team.id}`);
    await page.getByRole('link', { name: TIME_RX.reports }).click();
    await expect(page).toHaveURL(new RegExp(`/teams/${team.id}/reports$`));
    await page.getByRole('tab', { name: TIME_RX.tab }).click();
    await expect(summaryCard(page, TIME_RX.teamTotal)).toContainText('0m');
    await expect(main.getByText(/^nenhum tempo registrado neste período$/i)).toBeVisible();
    await expect(main.getByRole('button', { name: TIME_RX.download })).toBeDisabled();

    // Período: março, com as duas pontas inclusivas. Fica na URL.
    await chooseOption(page, TIME_RX.period, TIME_RX.custom);
    await main.getByLabel(TIME_RX.from, { exact: true }).fill(MARCH.from);
    // Espera a URL: duas mudanças no mesmo instante se sobrescrevem (setSearchParams não enfileira).
    await expect(page).toHaveURL(new RegExp(`from=${MARCH.from}`));
    await main.getByLabel(TIME_RX.to, { exact: true }).fill(MARCH.to);
    await expect(summaryCard(page, TIME_RX.teamTotal)).toContainText('6h 15m');
    await expect(page).toHaveURL(new RegExp(MARCH_URL.replaceAll('&', '.*')));

    const personRow = (name: string) => main.getByRole('button').filter({ hasText: name });
    await expect(personRow(member.user.name)).toContainText(/2 tarefas\s*4h 45m/);
    await expect(personRow(owner.user.name)).toContainText(/1 tarefa\s*1h 30m/);
    const rows = main.getByRole('rowgroup').nth(1).getByRole('row');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText(/E2E Trocar o banner.*4h$/);
    await expect(rows.nth(1)).toContainText(/E2E Trocar o banner.*1h 30m$/);
    await expect(rows.nth(2)).toContainText(/=SOMA\(A1\).*45m$/);
    await expect(main.getByRole('rowgroup').nth(2)).toContainText('6h 15m');

    // CSV: BOM, `;` em pt-BR, vírgula decimal e fórmula neutralizada.
    const downloading = page.waitForEvent('download');
    await main.getByRole('button', { name: TIME_RX.download }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^tempo-e2e-relatorio-\d+-2024-03-01-2024-03-31\.csv$/);
    const csv = readFileSync(await download.path(), 'utf8');
    expect(csv.charCodeAt(0), 'BOM para o Excel reconhecer UTF-8').toBe(0xfeff);
    expect(csv.slice(1).split('\r\n')).toEqual([
      'Tarefa nº;Título;Quadro;Pessoa;Último dia;Horas;Minutos',
      `1;E2E Trocar o banner;${board.name};${member.user.name};2024-03-31;4,00;240`,
      `1;E2E Trocar o banner;${board.name};${owner.user.name};2024-03-01;1,50;90`,
      `1;"'=SOMA(A1);""x""";${board2.name};${member.user.name};2024-03-12;0,75;45`,
    ]);

    // Pessoa: filtra as linhas, e o total da equipe continua o mesmo.
    await chooseOption(page, TIME_RX.person, member.user.name);
    await expect(summaryCard(page, TIME_RX.selectedTotal)).toContainText('4h 45m');
    await expect(summaryCard(page, TIME_RX.teamTotal)).toContainText('6h 15m');
    await expect(rows).toHaveCount(2);
    await expect(page).toHaveURL(new RegExp(`userId=${member.id}`));

    // Mais quadro: só a tarefa do segundo quadro. Recarregar mantém os filtros.
    await chooseOption(page, TIME_RX.board, board2.name);
    await expect(rows).toHaveCount(1);
    await page.reload();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(/=SOMA\(A1\).*45m$/);

    // Período invertido: aviso, sem dados.
    await main.getByLabel(TIME_RX.to, { exact: true }).fill('2024-02-01');
    await expect(main.getByRole('alert')).toContainText('A data inicial não pode ser posterior');
    await expect(rows).toHaveCount(0);

    // API: a subtarefa tem linha própria e conta uma vez; período inválido é 400.
    const full = await reportApi(page, team.id, { from: '2024-03-01', to: '2024-04-30' });
    expect(full).toMatchObject({ scope: 'TEAM', teamMinutes: 435, selectedMinutes: 435 });
    expect(full.byTask.map((t) => t.minutes).sort((x, y) => x - y)).toEqual([45, 60, 90, 240]);
    expect(full.byTask.find((t) => t.minutes === 60)).toMatchObject({ taskTitle: 'E2E Separar fotos', parentNumber: 1 });
    for (const bad of [{ from: MARCH.to, to: MARCH.from }, { from: '2023-01-01', to: '2024-01-02' }, { from: MARCH.from }]) {
      await expectProblem(await getReport(page, team.id, bad as Record<string, string>), 400, 'report.invalid_period');
    }

    await closeAll(owner, member);
  });

  test('MEMBER: total da equipe e só o próprio tempo, na tela e na API; o de outra pessoa dá 403', async ({ browser }) => {
    const { owner, member, team } = await reportSetup(browser, 'relatorio-m');
    const page = member.page;
    const main = page.getByRole('main');

    const loaded = waitForApi(page, 'GET', /\/reports\/time$/);
    await page.goto(`/teams/${team.id}/reports?tab=time&${MARCH_URL}`);
    const raw = await (await loaded).text();
    expect(raw, 'a resposta não pode trazer dados da outra pessoa').not.toContain(owner.id);
    expect(raw).not.toContain(owner.user.name);

    await expect(main.getByText(TIME_RX.memberNotice)).toBeVisible();
    await expect(summaryCard(page, TIME_RX.teamCard)).toContainText('6h 15m');
    await expect(summaryCard(page, TIME_RX.youCard)).toContainText('4h 45m');
    await expect(main.getByText(owner.user.name)).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: TIME_RX.person })).toHaveCount(0);
    await expect(main.getByRole('rowgroup').nth(1).getByRole('row')).toHaveCount(2);

    // Forçar o userId do dono na URL: mensagem traduzida, sem dados.
    await page.goto(`/teams/${team.id}/reports?tab=time&${MARCH_URL}&userId=${owner.id}`);
    await expect(main.getByRole('alert')).toContainText('Você só pode consultar os próprios dados.');
    await expect(main.getByText(owner.user.name)).toHaveCount(0);

    const own = await reportApi(page, team.id, MARCH);
    expect(own).toMatchObject({ scope: 'SELF', teamMinutes: 375, selectedMinutes: 285 });
    expect(own.byUser.map((u) => u.user.id)).toEqual([member.id]);
    expect(new Set(own.byTask.map((t) => t.user.id))).toEqual(new Set([member.id]));
    await expectProblem(await getReport(page, team.id, { ...MARCH, userId: owner.id }), 403, 'report.forbidden_user');
    // Pessoa que não existe dá a mesma resposta: não revela quem é da equipe.
    await expectProblem(
      await getReport(page, team.id, { ...MARCH, userId: '01900000-0000-7000-8000-000000000000' }),
      403,
      'report.forbidden_user',
    );

    // ADMIN vê tudo.
    await expectJson(await apiWrite(owner.page, 'PATCH', `/api/teams/${team.id}/members/${member.id}`, { role: 'ADMIN' }), 200);
    expect(await reportApi(page, team.id, MARCH)).toMatchObject({ scope: 'TEAM', selectedMinutes: 375 });

    await closeAll(owner, member);
  });

  test('acessibilidade e celular: tarefa e relatório sem violação e sem rolagem horizontal', async ({ browser }) => {
    test.setTimeout(90_000);
    const ctx = await reportSetup(browser, 'tempo-a11y');
    const { owner, member, team, board, task } = ctx;
    const page = owner.page;
    // Título e observação longos e sem espaço, o pior caso para a largura.
    const long = await createTaskApi(page, board.id, { title: `E2E${'palavra'.repeat(24)}` });
    await logTimeApi(page, long.id, 1440, '2024-03-15');
    await logTimeApi(page, task.id, 15, '2024-03-15', 'observação'.repeat(40));

    for (const [name, viewport] of [
      ['desktop', { width: 1280, height: 800 }],
      ['celular 390px', { width: 390, height: 844 }],
    ] as const) {
      await page.setViewportSize(viewport);

      await page.goto(taskUrl(ctx));
      const section = timeSection(taskPanel(page));
      await expect(timeItems(section)).toHaveCount(4);
      await section.scrollIntoViewIfNeeded();
      const overflow = await section.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect.soft(overflow, `seção de tempo larga demais (${name})`).toBeLessThanOrEqual(0);
      await section.getByRole('button', { name: TIME_RX.edit }).first().click();
      await expectNoSeriousA11yViolations(page, `tarefa com tempo (${name})`);
      await expectNoHorizontalScroll(page, `tarefa com tempo (${name})`);

      await page.goto(`/teams/${team.id}/reports?tab=time&${MARCH_URL}`);
      await expect(summaryCard(page, TIME_RX.teamTotal)).toContainText('30h 30m');
      await expectNoSeriousA11yViolations(page, `relatório (${name})`);
      await expectNoHorizontalScroll(page, `relatório (${name})`);
    }

    await closeAll(owner, member);
  });
});

// =====================================================================
// MCP
// =====================================================================

test.describe('tempo pelo MCP (fase 8)', () => {
  test('log_time registra em nome do usuário; editar, apagar e o relatório ficam fora do escopo do token', async ({
    browser,
    baseURL,
  }) => {
    const { owner, member, team, task } = await setup(browser, 'tempo-mcp');
    const { token } = await createAccessTokenApi(member.page, 'E2E tempo');
    const mcp = await connectMcp(baseURL!, token);
    let entryId = '';
    try {
      await logTimeApi(owner.page, task.id, 15, '2024-03-10');
      const logged = await mcp.ok<{ entry: { id: string; minutes: number }; taskTotalMinutes: number }>('log_time', {
        taskId: task.id,
        minutes: 90,
        workedOn: '2024-03-10',
        note: 'Pela LLM',
      });
      expect(logged).toMatchObject({ entry: { minutes: 90 }, taskTotalMinutes: 105 });
      entryId = logged.entry.id;
      expect(await mcp.ok('get_task', { taskId: task.id })).toMatchObject({ timeSpentMinutes: 105 });

      const badDate = await mcp.call('log_time', { taskId: task.id, minutes: 5, workedOn: '1999-01-01' });
      expect(badDate.isError).toBe(true);
      expect(badDate.text).toContain('time_entry.invalid_date');
      expect((await mcp.call('log_time', { taskId: task.id, minutes: 0, workedOn: '2024-03-10' })).isError).toBe(true);
    } finally {
      await mcp.close();
    }

    // Autor = dono do token.
    const entry = (await taskTimeApi(owner.page, task.id)).entries.find((e) => e.id === entryId);
    expect(entry).toMatchObject({ user: { id: member.id }, note: 'Pela LLM' });

    const http = await playwrightRequest.newContext({
      baseURL: baseURL!,
      extraHTTPHeaders: { ...E2E_CONTEXT_OPTIONS.extraHTTPHeaders, Authorization: `Bearer ${token}` },
    });
    expect((await http.get(`/api/tasks/${task.id}/time-entries`)).status()).toBe(200);
    await expectProblem(await http.patch(`/api/time-entries/${entryId}`, { data: { minutes: 1, version: 0 } }), 403, 'auth.token_scope');
    await expectProblem(await http.delete(`/api/time-entries/${entryId}`), 403, 'auth.token_scope');
    await expectProblem(
      await http.get(`/api/teams/${team.id}/reports/time?from=2024-03-01&to=2024-03-31`),
      403,
      'auth.token_scope',
    );
    await http.dispose();
    expect((await taskTimeApi(owner.page, task.id)).totalMinutes).toBe(105);

    await closeAll(owner, member);
  });
});
