import { expect, request as playwrightRequest, test, type Browser } from '@playwright/test';
import { expectNoHorizontalScroll, expectNoSeriousA11yViolations } from '../support/a11y';
import { joinTeam, newActor, type Actor } from '../support/actors';
import { apiWrite, expectProblem, type Team } from '../support/api';
import {
  createBoardApi,
  createTaskApi,
  createTeamApi,
  statusByCategory,
  type Board,
  type TaskSummary,
} from '../support/boards';
import { createSubtaskApi, waitForApi } from '../support/details';
import { me } from '../support/hooks';
import { E2E_CONTEXT_OPTIONS } from '../support/locale';
import { deleteMessagesTo } from '../support/mailpit';
import { createAccessTokenApi } from '../support/mcp';
import {
  PROGRESS_RX,
  assignApi,
  attentionGroup,
  createStatusApi,
  deliveryBars,
  getProgress,
  kpiCard,
  moveThrough,
  progressApi,
  type DeliveryStatus,
} from '../support/progress';
import { TIME_RX, browserToday, chooseOption } from '../support/time';

// Fase 9: relatório de andamento (docs/03-plano-de-implementacao.md, "Fase 9: contrato e regras").
//
// "Parada", mediana com horas de verdade e semanas passadas dependem de mexer em datas: ficam nos
// testes de integração do backend. Aqui tudo acontece hoje.

const usedEmails: string[] = [];
const TZ = 'America/Sao_Paulo'; // o mesmo timezoneId do playwright.config.ts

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

interface Scenario extends Ctx {
  canceled: DeliveryStatus;
  late: TaskSummary;
}

/**
 * Cinco tarefas, todas criadas hoje:
 * - Entregue (dono): A fazer → Em andamento → Concluído;
 * - Cancelada (membro): A fazer → Cancelado, que nasce contando como entrega;
 * - Reaberta (membro): foi a Concluído e voltou para Em andamento;
 * - Atrasada (dono): A fazer, com prazo vencido;
 * - Sem dono: A fazer, sem responsável.
 */
async function scenario(browser: Browser, label: string): Promise<Scenario> {
  const ctx = await setup(browser, label);
  const { owner, member, board, doing, done } = ctx;
  const page = owner.page;
  const canceled = await createStatusApi(page, board.id, { name: 'Cancelado', category: 'DONE' });
  expect(canceled.countsAsDelivery, 'o padrão é contar como entrega').toBe(true);

  const make = async (title: string, assigneeId: string | null, path: string[], dueDate?: string) => {
    const task = await createTaskApi(page, board.id, { title, dueDate });
    if (assigneeId) await assignApi(page, task.id, assigneeId);
    await moveThrough(page, task.id, ...path);
    return task;
  };
  await make('E2E Entregue', owner.id, [doing, done]);
  await make('E2E Cancelada', member.id, [canceled.id]);
  await make('E2E Reaberta', member.id, [done, doing]);
  const late = await make('E2E Atrasada', owner.id, [], '2020-01-15');
  await make('E2E Sem dono', null, []);
  return { ...ctx, canceled, late };
}

async function today(page: Actor['page']): Promise<Record<string, string>> {
  const day = await browserToday(page);
  return { from: day, to: day, tz: TZ };
}

async function closeAll(...actors: Actor[]): Promise<void> {
  for (const actor of actors) await actor.context.close();
}

test.describe('relatório de andamento (fase 9)', () => {
  test('OWNER: números, atenção, entregas, onde trava e carga; "Conta como entrega" desligado em Cancelado muda as entregas', async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const { owner, member, team, board, late, todo, doing } = await scenario(browser, 'andamento');
    const page = owner.page;
    const main = page.getByRole('main');

    const report = await progressApi(page, team.id, await today(page));
    expect(report).toMatchObject({
      scope: 'TEAM',
      attention: { staleDays: 7, taskCount: 2, stale: { count: 0 }, overdue: { count: 1 }, unassigned: { count: 1 } },
      deliveries: { created: 5, delivered: 2, reopened: 1, openNow: 3 },
      // Cancelada pulou o "Em andamento": conta como entrega, mas não entra no tempo.
      cycle: { measuredCount: 1 },
    });
    expect(report.deliveries.weeks).toHaveLength(1);
    expect(report.deliveries.weeks[0]).toMatchObject({ created: 5, delivered: 2 });
    expect(new Date(`${report.deliveries.weeks[0]!.weekStart}T00:00Z`).getUTCDay(), 'a semana começa na segunda').toBe(1);
    expect(report.cycle.statuses.map((s) => [s.statusId, s.taskCount])).toEqual([
      [todo, 5],
      [doing, 2],
    ]);

    // Tela: abre em Andamento, vinda do menu lateral.
    await page.goto(`/teams/${team.id}`);
    await page.getByRole('link', { name: TIME_RX.reports }).click();
    await expect(page.getByRole('tab', { name: PROGRESS_RX.tab })).toHaveAttribute('aria-selected', 'true');
    await expect(kpiCard(page, PROGRESS_RX.delivered)).toContainText(/2$/);
    await expect(kpiCard(page, PROGRESS_RX.created)).toContainText(/5$/);
    await expect(kpiCard(page, PROGRESS_RX.openNow)).toContainText(/3$/);
    await expect(kpiCard(page, PROGRESS_RX.needsAttention)).toContainText(/2$/);

    // Precisa de atenção.
    await expect(attentionGroup(page, PROGRESS_RX.stale)).toContainText('Nenhuma');
    const overdue = attentionGroup(page, PROGRESS_RX.overdue);
    await expect(overdue).toContainText(/venceu há \d+ dias/);
    await expect(overdue.getByRole('link', { name: /E2E Atrasada/ })).toHaveAttribute(
      'href',
      `/teams/${team.id}/boards/${board.id}/tasks/${late.id}`,
    );
    await expect(attentionGroup(page, PROGRESS_RX.unassigned).getByRole('link')).toHaveText(/E2E Sem dono/);

    // Entregas.
    await expect(main.getByText('5 criadas e 2 entregues: entraram 3 a mais do que foram entregues.')).toBeVisible();
    await expect(main.getByText('1 reaberta.')).toBeVisible();

    // Onde trava: pouca amostra, e as colunas na ordem do quadro.
    await expect(main.getByText('com base em 1 tarefa')).toBeVisible();
    await expect(main.getByText('Ainda são poucas tarefas para confiar neste número.')).toBeVisible();
    const columns = main.getByRole('heading', { name: 'Tempo mediano em cada coluna' }).locator('xpath=..').getByRole('listitem');
    await expect(columns).toHaveText([/A fazer.*5 tarefas/, /Em andamento.*2 tarefas/]);

    // Carga: a fazer, em andamento, atrasadas, paradas, entregues.
    const cells = (name: string) => main.getByRole('row').filter({ hasText: name }).getByRole('cell');
    await expect(cells(owner.user.name)).toHaveText([/./, '1', '0', '1', '0', '1']);
    await expect(cells(member.user.name)).toHaveText([/./, '0', '1', '0', '0', '1']);

    // "Conta como entrega" só aparece em status Finalizado; desligar em Cancelado tira a cancelada das entregas.
    await page.goto(`/teams/${team.id}/boards/${board.id}/settings`);
    const toggles = page.getByRole('button', { name: /^(conta como entrega|counts as delivery)/i });
    await expect(toggles).toHaveCount(2);
    const toggle = toggles.and(page.getByRole('button', { name: /cancelado/i }));
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const patched = waitForApi(page, 'PATCH', /\/api\/statuses\/[^/]+$/);
    await toggle.click();
    expect((await patched).status()).toBe(200);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await page.getByRole('link', { name: TIME_RX.reports }).click();
    await expect(kpiCard(page, PROGRESS_RX.delivered)).toContainText(/1$/);
    await expect(kpiCard(page, PROGRESS_RX.openNow)).toContainText(/3$/); // cancelada continua encerrada
    await expect(cells(member.user.name)).toHaveText([/./, '0', '1', '0', '0', '0']);

    await closeAll(owner, member);
  });

  test('API: reabrir e entregar de novo, subtarefa, filtros de pessoa e quadro, e validação', async ({ browser }) => {
    const { owner, member, team, board, doing, done } = await setup(browser, 'andamento-api');
    const page = owner.page;
    const period = await today(page);
    const canceled = await createStatusApi(page, board.id, { name: 'Cancelado', category: 'DONE', countsAsDelivery: false });
    expect(canceled.countsAsDelivery).toBe(false);

    const task = await createTaskApi(page, board.id, { title: 'E2E Vai e volta' });
    const deliveries = async (extra: Record<string, string> = {}) =>
      (await progressApi(page, team.id, { ...period, ...extra })).deliveries;

    // Cancelado encerra, mas não é entrega.
    await moveThrough(page, task.id, doing, canceled.id);
    expect(await deliveries()).toMatchObject({ created: 1, delivered: 0, reopened: 0, openNow: 0 });
    // De um finalizado para outro não é reabertura.
    await moveThrough(page, task.id, done);
    expect(await deliveries()).toMatchObject({ delivered: 1, reopened: 0, openNow: 0 });
    // Reaberta deixa de contar como entregue.
    await moveThrough(page, task.id, doing);
    expect(await deliveries()).toMatchObject({ delivered: 0, reopened: 1, openNow: 1 });
    // Entregue de novo conta uma vez só; a reabertura fica.
    await moveThrough(page, task.id, done);
    expect(await deliveries()).toMatchObject({ delivered: 1, reopened: 1, openNow: 0 });

    // Subtarefa conta como tarefa; a pessoa é o responsável atual.
    const sub = await createSubtaskApi(page, board.id, task.id, { title: 'E2E Subtarefa' });
    await assignApi(page, sub.id, member.id);
    expect(await deliveries()).toMatchObject({ created: 2, openNow: 1 });
    expect(await deliveries({ userId: member.id })).toMatchObject({ created: 1, delivered: 0, openNow: 1 });
    expect((await progressApi(page, team.id, { ...period, userId: member.id })).workload.map((w) => w.user.id)).toEqual([member.id]);
    const board2 = await createBoardApi(page, team.id, 'E2E Outro quadro');
    expect(await deliveries({ boardId: board2.id })).toMatchObject({ created: 0, delivered: 0, openNow: 0 });

    // Atenção e "em aberto" são o retrato de agora; o resto respeita o período, com todas as semanas.
    const past = await progressApi(page, team.id, { from: '2024-03-01', to: '2024-03-31', tz: TZ, staleDays: '1' });
    expect(past.deliveries).toMatchObject({ created: 0, delivered: 0, reopened: 0, openNow: 1 });
    expect(past.deliveries.weeks.map((w) => w.weekStart)).toEqual([
      '2024-02-26',
      '2024-03-04',
      '2024-03-11',
      '2024-03-18',
      '2024-03-25',
    ]);
    expect(past.cycle).toMatchObject({ measuredCount: 0, medianHours: null, p85Hours: null, statuses: [] });
    expect(past.attention).toMatchObject({ staleDays: 1, stale: { count: 0 } }); // tudo foi mexido hoje

    for (const bad of [{ from: '2024-03-02', to: '2024-03-01' }, { from: '2023-01-01', to: '2024-01-02' }, { to: '2024-01-01' }]) {
      await expectProblem(await getProgress(page, team.id, bad as Record<string, string>), 400, 'report.invalid_period');
    }
    await expectProblem(await getProgress(page, team.id, { ...period, tz: 'Marte/Base' }), 400, 'report.invalid_timezone');
    for (const staleDays of ['0', '91', 'x']) {
      expect((await getProgress(page, team.id, { ...period, staleDays })).status(), `staleDays=${staleDays}`).toBe(400);
    }

    await closeAll(owner, member);
  });

  test('MEMBER vê as entregas da equipe e só a própria carga; outra pessoa dá 403, outra equipe 404 e token 403', async ({
    browser,
    baseURL,
  }) => {
    const { owner, member, team, board } = await scenario(browser, 'andamento-m');
    const page = member.page;
    const main = page.getByRole('main');
    const period = await today(page);

    await page.goto(`/teams/${team.id}/reports`);
    await expect(kpiCard(page, PROGRESS_RX.delivered)).toContainText(/2$/);
    await expect(main.getByRole('heading', { name: PROGRESS_RX.ownWorkload })).toBeVisible();
    await expect(main.getByRole('row').filter({ hasText: member.user.name })).toBeVisible();
    await expect(main.getByRole('row').filter({ hasText: owner.user.name })).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: TIME_RX.person })).toHaveCount(0);

    const own = await progressApi(page, team.id, period);
    expect(own.scope).toBe('SELF');
    expect(own.workload).toEqual([expect.objectContaining({ inProgress: 1, delivered: 1, user: expect.objectContaining({ id: member.id }) })]);
    await expectProblem(await getProgress(page, team.id, { ...period, userId: owner.id }), 403, 'report.forbidden_user');

    // Outra equipe: 404, mesmo com parâmetros inválidos, e o quadro alheio não entra no próprio relatório.
    const outsider = await person(browser, 'andamento-fora');
    const otherTeam = await createTeamApi(outsider.page, `E2E andamento-fora ${Date.now()}`);
    await expectProblem(await getProgress(outsider.page, team.id, period), 404);
    await expectProblem(await getProgress(outsider.page, team.id, { from: 'x', to: 'y', tz: 'z' }), 404);
    await expectProblem(await getProgress(outsider.page, otherTeam.id, { ...period, boardId: board.id }), 404);

    const { token } = await createAccessTokenApi(owner.page, 'E2E andamento');
    const http = await playwrightRequest.newContext({
      baseURL: baseURL!,
      extraHTTPHeaders: { ...E2E_CONTEXT_OPTIONS.extraHTTPHeaders, Authorization: `Bearer ${token}` },
    });
    await expectProblem(await http.get(`/api/teams/${team.id}/reports/progress?${new URLSearchParams(period)}`), 403, 'auth.token_scope');
    await http.dispose();

    await closeAll(owner, member, outsider);
  });

  test('abas e filtros ficam na URL e valem nas duas abas; abas e gráfico funcionam pelo teclado', async ({ browser }) => {
    const { owner, member, team } = await scenario(browser, 'andamento-url');
    const page = owner.page;
    const main = page.getByRole('main');
    const progressTab = page.getByRole('tab', { name: PROGRESS_RX.tab });
    const timeTab = page.getByRole('tab', { name: PROGRESS_RX.timeTab });

    await page.goto(`/teams/${team.id}/reports`);
    await chooseOption(page, TIME_RX.person, member.user.name);
    await expect(kpiCard(page, PROGRESS_RX.created)).toContainText(/2$/);
    await chooseOption(page, TIME_RX.period, /^(últimos 30 dias|last 30 days)$/i);
    await expect(page).toHaveURL(/period=last_30_days/);

    // Setas trocam de aba e levam o foco; os filtros continuam.
    await progressTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(timeTab).toBeFocused();
    await expect(timeTab).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/tab=time/);
    await expect(page).toHaveURL(new RegExp(`userId=${member.id}`));
    await page.reload();
    await expect(timeTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('combobox', { name: TIME_RX.person })).toContainText(member.user.name);
    await timeTab.focus();
    await page.keyboard.press('Home');
    await expect(progressTab).toBeFocused();
    await expect(page).not.toHaveURL(/tab=/);
    await expect(kpiCard(page, PROGRESS_RX.created)).toContainText(/2$/);

    // Gráfico: cada barra recebe foco, diz os números no nome e os mostra na tela.
    const bars = deliveryBars(page);
    const last = bars.last();
    await expect(last).toHaveAccessibleName(/Criadas: 2, entregues: 1$/);
    await last.focus();
    await expect(main.getByRole('status').filter({ hasText: /Criadas: 2, entregues: 1$/ })).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(bars.nth((await bars.count()) - 2)).toBeFocused();

    // E há a alternativa em tabela.
    await main.getByText(PROGRESS_RX.viewAsTable).click();
    const table = main.getByRole('table').filter({ hasText: 'Semana' });
    await expect(table.getByRole('row')).toHaveCount((await bars.count()) + 1);
    await expect(table.getByRole('row').last().getByRole('cell')).toHaveText([/./, '2', '1']);

    await closeAll(owner, member);
  });

  test('acessibilidade e celular: andamento e configurações do quadro sem violação e sem rolagem horizontal', async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { owner, member, team, board } = await scenario(browser, 'andamento-a11y');
    const page = owner.page;
    // Pior caso de largura: título e status longos, sem espaço.
    await createTaskApi(page, board.id, { title: `E2E${'palavra'.repeat(24)}`, dueDate: '2020-01-01' });
    await createStatusApi(page, board.id, { name: 'Cancelado'.repeat(6), category: 'DONE' });

    for (const [name, viewport] of [
      ['desktop', { width: 1280, height: 800 }],
      ['celular 360px', { width: 360, height: 740 }],
    ] as const) {
      await page.setViewportSize(viewport);
      // Período longo: o gráfico com mais barras.
      const { to } = await today(page);
      const from = new Date(Date.parse(`${to}T00:00Z`) - 180 * 86_400_000).toISOString().slice(0, 10);
      await page.goto(`/teams/${team.id}/reports?period=custom&from=${from}&to=${to}`);
      await expect(kpiCard(page, PROGRESS_RX.created)).toContainText(/6$/);
      await page.getByText(PROGRESS_RX.viewAsTable).click();
      await expectNoSeriousA11yViolations(page, `andamento (${name})`);
      await expectNoHorizontalScroll(page, `andamento (${name})`);

      await page.goto(`/teams/${team.id}/boards/${board.id}/settings`);
      await expect(page.getByRole('button', { name: /^conta como entrega/i })).toHaveCount(3);
      await expectNoSeriousA11yViolations(page, `configurações do quadro (${name})`);
      await expectNoHorizontalScroll(page, `configurações do quadro (${name})`);
    }

    await closeAll(owner, member);
  });
});
