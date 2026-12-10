import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import type { ProgressReport, TimeReport } from '../api/reportsApi';
import { formatIsoLocalDate } from '../lib/reportPeriods';

const USER_ANA = {
  id: '01950000-0000-7000-8000-000000000001',
  email: 'ana@opendashboard.dev',
  name: 'Ana Silva',
  avatarUrl: null,
  locale: 'pt-BR',
};

const USER_BETO = {
  id: '01950000-0000-7000-8000-000000000002',
  email: 'beto@opendashboard.dev',
  name: 'Beto Costa',
  avatarUrl: null,
  locale: 'pt-BR',
};

const TEAM_ID = '01950000-0000-7000-8000-000000000101';
const BOARD_ID = '01950000-0000-7000-8000-000000000301';
const BOARD_2_ID = '01950000-0000-7000-8000-000000000302';

function daysAgoIsoDate(days: number): string {
  const now = new Date();
  return formatIsoLocalDate(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - days),
  );
}

function daysAgoTimestamp(days: number): string {
  return new Date(Date.now() - days * 86_400_000 - 3_600_000).toISOString();
}

const TEAM_REPORT_ALL: TimeReport = {
  from: '2026-12-01',
  to: '2026-12-31',
  scope: 'TEAM',
  teamMinutes: 300,
  selectedMinutes: 300,
  byUser: [
    {
      user: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
      active: true,
      minutes: 180,
      taskCount: 2,
    },
    {
      user: { id: USER_BETO.id, name: USER_BETO.name, avatarUrl: null },
      active: false,
      minutes: 120,
      taskCount: 1,
    },
  ],
  byTask: [
    {
      taskId: 'task-1',
      taskNumber: 10,
      taskTitle: 'Configurar relatório',
      parentNumber: null,
      boardId: BOARD_ID,
      boardName: 'Sprint 8',
      user: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
      minutes: 180,
      lastWorkedOn: '2026-12-10',
    },
    {
      taskId: 'task-2',
      taskNumber: 11,
      taskTitle: 'Exportar CSV',
      parentNumber: 10,
      boardId: BOARD_ID,
      boardName: 'Sprint 8',
      user: { id: USER_BETO.id, name: USER_BETO.name, avatarUrl: null },
      minutes: 120,
      lastWorkedOn: '2026-12-09',
    },
  ],
};

const TEAM_REPORT_ANA_ONLY: TimeReport = {
  ...TEAM_REPORT_ALL,
  selectedMinutes: 180,
  byUser: [TEAM_REPORT_ALL.byUser[0]!],
  byTask: [TEAM_REPORT_ALL.byTask[0]!],
};

const MEMBER_SELF_REPORT: TimeReport = {
  from: '2026-12-01',
  to: '2026-12-31',
  scope: 'SELF',
  teamMinutes: 300,
  selectedMinutes: 120,
  byUser: [
    {
      user: { id: USER_BETO.id, name: USER_BETO.name, avatarUrl: null },
      active: true,
      minutes: 120,
      taskCount: 1,
    },
  ],
  byTask: [TEAM_REPORT_ALL.byTask[1]!],
};

function buildRichProgressReport(
  overrides: Partial<ProgressReport> = {},
): ProgressReport {
  const staleTasks = Array.from({ length: 6 }, (_, index) => ({
    taskId: `stale-${index + 1}`,
    taskNumber: 100 + index,
    taskTitle: `Tarefa parada ${index + 1}`,
    parentNumber: null,
    boardId: BOARD_ID,
    boardName: 'Sprint 8',
    statusName: 'Em andamento',
    assignee: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
    dueDate: null,
    lastActivityAt: daysAgoTimestamp(13 - index),
  }));

  return {
    from: '2026-12-01',
    to: '2026-12-31',
    scope: 'TEAM',
    attention: {
      staleDays: 7,
      taskCount: 8,
      stale: {
        count: 120,
        tasks: staleTasks,
      },
      overdue: {
        count: 1,
        tasks: [
          {
            taskId: 'overdue-1',
            taskNumber: 201,
            taskTitle: 'Corrigir prazo crítico',
            parentNumber: null,
            boardId: BOARD_ID,
            boardName: 'Sprint 8',
            statusName: 'Em revisão',
            assignee: { id: USER_BETO.id, name: USER_BETO.name, avatarUrl: null },
            dueDate: daysAgoIsoDate(5),
            lastActivityAt: daysAgoTimestamp(2),
          },
        ],
      },
      unassigned: {
        count: 1,
        tasks: [
          {
            taskId: 'unassigned-1',
            taskNumber: 202,
            taskTitle: 'Definir escopo do módulo',
            parentNumber: null,
            boardId: BOARD_ID,
            boardName: 'Sprint 8',
            statusName: 'A fazer',
            assignee: null,
            dueDate: null,
            lastActivityAt: daysAgoTimestamp(4),
          },
        ],
      },
    },
    deliveries: {
      created: 12,
      delivered: 9,
      reopened: 2,
      openNow: 15,
      weeks: [
        { weekStart: '2026-12-07', created: 5, delivered: 3 },
        { weekStart: '2026-12-14', created: 7, delivered: 6 },
      ],
    },
    cycle: {
      measuredCount: 3,
      medianHours: 36,
      p85Hours: 72,
      statuses: [
        {
          boardId: BOARD_ID,
          boardName: 'Sprint 8',
          statusId: 'st-1',
          statusName: 'Em andamento',
          medianHours: 24,
          taskCount: 3,
        },
        {
          boardId: BOARD_ID,
          boardName: 'Sprint 8',
          statusId: 'st-2',
          statusName: 'Em revisão',
          medianHours: 12,
          taskCount: 3,
        },
      ],
    },
    workload: [
      {
        user: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
        active: true,
        notStarted: 2,
        inProgress: 3,
        overdue: 0,
        stale: 1,
        delivered: 6,
      },
      {
        user: { id: USER_BETO.id, name: USER_BETO.name, avatarUrl: null },
        active: false,
        notStarted: 0,
        inProgress: 1,
        overdue: 1,
        stale: 0,
        delivered: 3,
      },
    ],
    ...overrides,
  };
}

const EMPTY_PROGRESS_REPORT: ProgressReport = {
  from: '2026-12-01',
  to: '2026-12-31',
  scope: 'TEAM',
  attention: {
    staleDays: 7,
    taskCount: 0,
    stale: { count: 0, tasks: [] },
    overdue: { count: 0, tasks: [] },
    unassigned: { count: 0, tasks: [] },
  },
  deliveries: {
    created: 0,
    delivered: 0,
    reopened: 0,
    openNow: 0,
    weeks: [],
  },
  cycle: {
    measuredCount: 0,
    medianHours: null,
    p85Hours: null,
    statuses: [],
  },
  workload: [],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getRequestInfo(input: RequestInfo | URL) {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  const parsed = new URL(raw, 'http://localhost');
  return {
    pathname: parsed.pathname,
    searchParams: parsed.searchParams,
  };
}

function renderApp(initialEntries: string[]) {
  const queryClient = createAppQueryClient();
  queryClient.setDefaultOptions({
    queries: {
      ...queryClient.getDefaultOptions().queries,
      retryDelay: 0,
    },
  });
  return render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <AppRoutes showDevLogin />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('ReportsPage and sidebar navigation', () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=test-csrf; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults to Progress tab, fetches only the visible tab, preserves filters across keyboard/click tab switches, and supports Time Spent OWNER flow', async () => {
    const user = userEvent.setup();
    const progressQueries: string[] = [];
    const timeQueries: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname, searchParams } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'OWNER',
            memberCount: 2,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'OWNER',
          memberCount: 2,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) {
        return jsonResponse([
          {
            userId: USER_ANA.id,
            name: USER_ANA.name,
            email: USER_ANA.email,
            avatarUrl: null,
            role: 'OWNER',
            joinedAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/invitations`) {
        return jsonResponse([]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/boards`) {
        return jsonResponse([
          {
            id: BOARD_ID,
            name: 'Sprint 8',
            taskCount: 2,
            updatedAt: '2026-12-02T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/home`) {
        return jsonResponse({
          myTasks: { count: 0, tasks: [] },
          boards: [],
          activity: [],
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        progressQueries.push(searchParams.toString());
        return jsonResponse(buildRichProgressReport());
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/time`) {
        timeQueries.push(searchParams.toString());
        if (searchParams.get('userId') === USER_ANA.id) {
          return jsonResponse(TEAM_REPORT_ANA_ONLY);
        }
        return jsonResponse(TEAM_REPORT_ALL);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/members`]);

    // Sidebar has Relatórios link right after Membros
    const nav = await screen.findByRole('navigation', { name: 'Navegação principal' });
    const links = within(nav).getAllByRole('link');
    const membersIndex = links.findIndex((link) => link.textContent === 'Membros');
    const reportsIndex = links.findIndex((link) => link.textContent === 'Relatórios');
    expect(membersIndex).toBeGreaterThanOrEqual(0);
    expect(reportsIndex).toBe(membersIndex + 1);

    await user.click(links[reportsIndex]!);

    expect(
      await screen.findByRole('heading', { name: 'Relatórios' }),
    ).toBeInTheDocument();

    // Default tab is Andamento; only /reports/progress was fetched; CSV button is hidden
    const progressTab = screen.getByRole('tab', { name: 'Andamento' });
    const timeTab = screen.getByRole('tab', { name: 'Tempo gasto' });
    expect(progressTab).toHaveAttribute('aria-selected', 'true');
    expect(timeTab).toHaveAttribute('aria-selected', 'false');
    expect(
      screen.queryByRole('button', { name: 'Baixar planilha' }),
    ).not.toBeInTheDocument();

    await waitFor(() => {
      expect(progressQueries.length).toBe(1);
      expect(progressQueries[0]).toContain('tz=');
    });
    expect(timeQueries).toHaveLength(0);

    // Filter by Ana on Progress tab -> then switch to Tempo gasto via ArrowRight -> filter is preserved
    const anaProgressButtons = within(screen.getByRole('main')).getAllByRole('button', {
      name: /Ana Silva/,
    });
    await user.click(anaProgressButtons[0]!);
    await waitFor(() => {
      expect(progressQueries.some((q) => q.includes(`userId=${USER_ANA.id}`))).toBe(true);
    });

    progressTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(timeTab).toHaveAttribute('aria-selected', 'true');
    expect(timeTab).toHaveFocus();

    await waitFor(() => {
      expect(timeQueries.length).toBe(1);
      expect(timeQueries[0]).toContain(`userId=${USER_ANA.id}`);
    });
    expect(await screen.findByText('Total selecionado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Baixar planilha' })).toBeEnabled();

    // Clear person filter by clicking Ana again -> "Total selecionado" disappears when equal to team total
    await user.click(
      within(screen.getByRole('main')).getByRole('button', { name: /Ana Silva/ }),
    );
    await waitFor(() => {
      expect(screen.queryByText('Total selecionado')).not.toBeInTheDocument();
    });
    expect(screen.getByText('ex-membro')).toBeInTheDocument();
    expect(screen.getAllByText('↳ #10').length).toBeGreaterThan(0);
  });

  it('renders Progress tab sections (KPIs, attention with cap, chart, cycle time, workload) and respects multi-board vs single-board column hint', async () => {
    const user = userEvent.setup();
    const report = buildRichProgressReport();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'OWNER',
            memberCount: 2,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'OWNER',
          memberCount: 2,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/invitations`) {
        return jsonResponse([]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/boards`) {
        return jsonResponse([
          {
            id: BOARD_ID,
            name: 'Sprint 8',
            taskCount: 8,
            updatedAt: '2026-12-02T12:00:00Z',
          },
          {
            id: BOARD_2_ID,
            name: 'Roadmap',
            taskCount: 4,
            updatedAt: '2026-12-02T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(report);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    const { unmount } = renderApp([`/teams/${TEAM_ID}/reports`]);

    // 4 KPI cards
    expect((await screen.findAllByText('Entregues no período')).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText('Criadas no período')).toBeInTheDocument();
    expect(screen.getByText('Em aberto agora')).toBeInTheDocument();
    expect(screen.getByText('Requerem atenção')).toBeInTheDocument();

    // Attention section: snapshot hint, 3 groups, reasons, 5-item cap + Ver todas (120) + capped notice
    expect(screen.getByText('Requer atenção')).toBeInTheDocument();
    expect(screen.getByText('Situação atual')).toBeInTheDocument();
    expect(screen.getByText('Tarefa parada 1')).toBeInTheDocument();
    expect(screen.queryByText('Tarefa parada 6')).not.toBeInTheDocument();
    expect(screen.getByText('sem atividade há 13 dias')).toBeInTheDocument();
    expect(screen.getByText('atrasada há 5 dias')).toBeInTheDocument();
    expect(screen.getByText('Definir escopo do módulo')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ver todas (120)' }));
    expect(screen.getByText('Tarefa parada 6')).toBeInTheDocument();
    expect(screen.getByText('Exibindo 100 de 120 tarefas.')).toBeInTheDocument();

    // Deliveries chart: queue sentence + reopened + table details
    expect(
      screen.getByText('12 criadas e 9 entregues: saldo de +3.'),
    ).toBeInTheDocument();
    expect(screen.getByText('2 reabertas.')).toBeInTheDocument();
    expect(screen.getByText('Ver em tabela')).toBeInTheDocument();

    // Cycle time: median, p85, low-sample warning (< 5), and multi-board hint
    expect(
      screen.getByText('Tempo mediano de conclusão').nextElementSibling,
    ).toHaveTextContent('1,5 dia');
    expect(
      screen.getByText('85% concluídas em até').nextElementSibling,
    ).toHaveTextContent('3 dias');
    expect(screen.getByText('com base em 3 tarefas')).toBeInTheDocument();
    expect(screen.getByText('Amostra pequena. O valor pode variar.')).toBeInTheDocument();
    expect(
      screen.getByText('Selecione um quadro para ver o tempo por coluna.'),
    ).toBeInTheDocument();

    // Workload section shows former member tag
    expect(screen.getByText('Carga da equipe')).toBeInTheDocument();
    expect(screen.getAllByText('ex-membro').length).toBeGreaterThan(0);

    // Filtering by a specific board reveals median time per column bars
    unmount();
    renderApp([`/teams/${TEAM_ID}/reports?boardId=${BOARD_ID}`]);
    expect(await screen.findByText('Tempo mediano por coluna')).toBeInTheDocument();
    expect(
      screen.queryByText('Selecione um quadro para ver o tempo por coluna.'),
    ).not.toBeInTheDocument();
    expect(screen.getByText('1 dia')).toBeInTheDocument();
    expect(screen.getByText('12 h')).toBeInTheDocument();
  });

  it('renders Progress empty state for team without tasks and MEMBER SELF view with Sua carga', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_BETO);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'MEMBER',
            memberCount: 2,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'MEMBER',
          memberCount: 2,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/invitations`) {
        return jsonResponse([]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/boards`) {
        return jsonResponse([
          {
            id: BOARD_ID,
            name: 'Sprint 8',
            taskCount: 0,
            updatedAt: '2026-12-02T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(EMPTY_PROGRESS_REPORT);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    const { unmount } = renderApp([`/teams/${TEAM_ID}/reports`]);

    expect(await screen.findByText('Nenhuma tarefa')).toBeInTheDocument();
    const openBoardLink = screen.getByRole('link', { name: 'Abrir quadro' });
    expect(openBoardLink).toHaveAttribute('href', `/teams/${TEAM_ID}/boards/${BOARD_ID}`);
    unmount();

    // MEMBER SELF progress view with zero measured cycle and empty attention groups
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_BETO);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'MEMBER',
            memberCount: 2,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'MEMBER',
          memberCount: 2,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(
          buildRichProgressReport({
            scope: 'SELF',
            attention: {
              staleDays: 7,
              taskCount: 0,
              stale: { count: 0, tasks: [] },
              overdue: { count: 0, tasks: [] },
              unassigned: { count: 0, tasks: [] },
            },
            cycle: {
              measuredCount: 0,
              medianHours: null,
              p85Hours: null,
              statuses: [],
            },
            workload: [
              {
                user: { id: USER_BETO.id, name: USER_BETO.name, avatarUrl: null },
                active: true,
                notStarted: 1,
                inProgress: 2,
                overdue: 0,
                stale: 0,
                delivered: 4,
              },
            ],
          }),
        );
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/reports`]);

    expect(await screen.findByText('Sua carga')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Exibindo apenas a sua carga. A visão completa é restrita ao dono e aos admins.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Dados insuficientes.')).toBeInTheDocument();
    expect(screen.getAllByText('Nenhuma')).toHaveLength(3);
    expect(screen.queryByRole('combobox', { name: 'Pessoa' })).not.toBeInTheDocument();
  });

  it('shows deliveries bar values on tap/click without toggling off, clears on Escape, uses neutral plural format, and hides Unassigned when filtering by person', async () => {
    const user = userEvent.setup();
    const report = buildRichProgressReport({
      deliveries: {
        created: 1,
        delivered: 0,
        reopened: 0,
        openNow: 1,
        weeks: [
          { weekStart: '2026-12-07', created: 1, delivered: 0 },
          { weekStart: '2026-12-14', created: 0, delivered: 1 },
        ],
      },
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'OWNER',
            memberCount: 2,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'OWNER',
          memberCount: 2,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/invitations`) {
        return jsonResponse([]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/boards`) {
        return jsonResponse([
          {
            id: BOARD_ID,
            name: 'Sprint 8',
            taskCount: 2,
            updatedAt: '2026-12-02T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(report);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    const { unmount } = renderApp([`/teams/${TEAM_ID}/reports`]);

    expect(
      await screen.findByText('1 criada e 0 entregues: saldo de +1.'),
    ).toBeInTheDocument();

    const firstBar = screen.getByRole('button', {
      name: /Criadas: 1, entregues: 0$/,
    });
    const secondBar = screen.getByRole('button', {
      name: /Criadas: 0, entregues: 1$/,
    });
    expect(firstBar).not.toHaveAttribute('aria-pressed');

    // Simulating touch/desktop sequence: mouseenter + focus + click keeps the tooltip open
    fireEvent.mouseEnter(firstBar);
    fireEvent.focus(firstBar);
    fireEvent.click(firstBar);
    expect(screen.getByRole('status')).toHaveTextContent('Criadas: 1, entregues: 0');

    // Clicking again still keeps it open
    fireEvent.click(firstBar);
    expect(screen.getByRole('status')).toHaveTextContent('Criadas: 1, entregues: 0');

    // Clicking the other bar switches to it
    fireEvent.click(secondBar);
    expect(screen.getByRole('status')).toHaveTextContent('Criadas: 0, entregues: 1');

    // Escape dismisses tooltip
    await user.keyboard('{Escape}');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Selecione uma barra para ver os valores.',
    );

    // Without person filter, "Sem responsável" is visible
    expect(screen.getByText('Sem responsável')).toBeInTheDocument();

    // With person filter, "Sem responsável" block is hidden
    unmount();
    renderApp([`/teams/${TEAM_ID}/reports?userId=${USER_ANA.id}`]);
    expect(await screen.findByText('Requer atenção')).toBeInTheDocument();
    expect(screen.queryByText('Sem responsável')).not.toBeInTheDocument();
  });

  it('distinguishes quiet period empty state from team-without-tasks empty state and shows normal screen when tasks are open', async () => {
    let reportToReturn: ProgressReport = EMPTY_PROGRESS_REPORT;
    let boardsToReturn = [
      {
        id: BOARD_ID,
        name: 'Sprint 8',
        taskCount: 5,
        updatedAt: '2026-12-02T12:00:00Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'OWNER',
            memberCount: 1,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'OWNER',
          memberCount: 1,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/invitations`) {
        return jsonResponse([]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/boards`) {
        return jsonResponse(boardsToReturn);
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(reportToReturn);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    // 1. Board has tasks (taskCount: 5), openNow=0 and no activity in period -> "Sem dados no período"
    const first = renderApp([`/teams/${TEAM_ID}/reports`]);
    expect(await screen.findByText('Sem dados no período')).toBeInTheDocument();
    expect(
      screen.getByText('Selecione outro período ou altere os filtros.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Nenhuma tarefa')).not.toBeInTheDocument();
    first.unmount();

    // 2. openNow > 0 with 0 created/delivered -> shows normal screen with KPI cards
    reportToReturn = {
      ...EMPTY_PROGRESS_REPORT,
      deliveries: {
        created: 0,
        delivered: 0,
        reopened: 0,
        openNow: 2,
        weeks: [{ weekStart: '2026-12-07', created: 0, delivered: 0 }],
      },
    };
    const second = renderApp([`/teams/${TEAM_ID}/reports`]);
    expect(await screen.findByText('Em aberto agora')).toBeInTheDocument();
    expect(screen.queryByText('Sem dados no período')).not.toBeInTheDocument();
    expect(screen.queryByText('Nenhuma tarefa')).not.toBeInTheDocument();
    second.unmount();

    // 3. No board has tasks and no filters -> "Nenhuma tarefa"
    reportToReturn = EMPTY_PROGRESS_REPORT;
    boardsToReturn = [
      {
        id: BOARD_ID,
        name: 'Sprint 8',
        taskCount: 0,
        updatedAt: '2026-12-02T12:00:00Z',
      },
    ];
    renderApp([`/teams/${TEAM_ID}/reports`]);
    expect(await screen.findByText('Nenhuma tarefa')).toBeInTheDocument();
  });

  it('retries once with tz=UTC when progress API rejects browser timezone with 400 report.invalid_timezone', async () => {
    const requestedTimeZones: string[] = [];
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      locale: 'pt-BR',
      calendar: 'gregory',
      numberingSystem: 'latn',
      timeZone: 'Mars/Olympus',
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname, searchParams } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'OWNER',
            memberCount: 1,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'OWNER',
          memberCount: 1,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        const tz = searchParams.get('tz') ?? '';
        requestedTimeZones.push(tz);
        if (tz !== 'UTC') {
          return jsonResponse({ code: 'report.invalid_timezone', status: 400 }, 400);
        }
        return jsonResponse(buildRichProgressReport());
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/reports`]);

    expect(await screen.findByText('Requer atenção')).toBeInTheDocument();
    expect(requestedTimeZones).toEqual(['Mars/Olympus', 'UTC']);
  });

  it('renders MEMBER SELF time report on ?tab=time with Team/You cards, notice, and no person filter', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_BETO);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'MEMBER',
            memberCount: 2,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'MEMBER',
          memberCount: 2,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/reports/time`) {
        return jsonResponse(MEMBER_SELF_REPORT);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/reports?tab=time`]);

    expect(
      await screen.findByText(
        'Exibindo o total da equipe e o seu tempo. O detalhamento por pessoa é restrito ao dono e aos admins.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Equipe')).toBeInTheDocument();
    expect(screen.getByText('Você')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Pessoa' })).not.toBeInTheDocument();
  });

  it('blocks API fetch on invalid custom range and shows helpful Time Spent empty state with Abrir quadro link', async () => {
    let reportFetchCount = 0;
    let boardsResponse: Array<{
      id: string;
      name: string;
      taskCount: number;
      updatedAt: string;
    }> = [
      {
        id: BOARD_ID,
        name: 'Sprint 8',
        taskCount: 2,
        updatedAt: '2026-12-02T12:00:00Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'OWNER',
            memberCount: 1,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'OWNER',
          memberCount: 1,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/invitations`) {
        return jsonResponse([]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/boards`) {
        return jsonResponse(boardsResponse);
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/time`) {
        reportFetchCount += 1;
        return jsonResponse({
          from: '2026-12-01',
          to: '2026-12-31',
          scope: 'TEAM',
          teamMinutes: 0,
          selectedMinutes: 0,
          byUser: [],
          byTask: [],
        } satisfies TimeReport);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    const { unmount } = renderApp([
      `/teams/${TEAM_ID}/reports?tab=time&period=custom&from=2026-12-20&to=2026-12-01`,
    ]);

    expect(
      await screen.findByText('A data inicial não pode ser posterior à final.'),
    ).toBeInTheDocument();
    expect(reportFetchCount).toBe(0);
    expect(screen.getByRole('button', { name: 'Baixar planilha' })).toBeDisabled();

    // Garbage period param falls back to default and renders helpful empty state + Abrir quadro
    unmount();
    const { unmount: unmountWithBoard } = renderApp([
      `/teams/${TEAM_ID}/reports?tab=time&period=lixo&boardId=${BOARD_ID}`,
    ]);

    expect(
      await screen.findByText('Nenhum tempo registrado neste período'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Registre o tempo na seção Tempo gasto de cada tarefa. Ou altere os filtros.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir quadro' })).toHaveAttribute(
      'href',
      `/teams/${TEAM_ID}/boards/${BOARD_ID}`,
    );
    expect(reportFetchCount).toBe(1);
    expect(screen.getByRole('button', { name: 'Baixar planilha' })).toBeDisabled();

    // Without boards, Abrir quadro button is omitted
    unmountWithBoard();
    boardsResponse = [];
    renderApp([`/teams/${TEAM_ID}/reports?tab=time`]);
    expect(
      await screen.findByText('Registre o tempo na seção Tempo gasto de cada tarefa.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Abrir quadro' })).not.toBeInTheDocument();
  });

  it('shows unknown person option for out-of-list UUID, offers Clear filters on 404, and preserves rapid From/To changes', async () => {
    const user = userEvent.setup();
    const UNKNOWN_USER_UUID = '01950000-0000-7000-8000-000000000999';
    const UNKNOWN_BOARD_UUID = '01950000-0000-7000-8000-000000000888';
    const seenQueries: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const { pathname, searchParams } = getRequestInfo(input);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') {
        return jsonResponse([
          {
            id: TEAM_ID,
            name: 'Produto',
            myRole: 'OWNER',
            memberCount: 1,
            createdAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}`) {
        return jsonResponse({
          id: TEAM_ID,
          name: 'Produto',
          myRole: 'OWNER',
          memberCount: 1,
          createdAt: '2026-12-01T12:00:00Z',
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/members`) {
        return jsonResponse([
          {
            userId: USER_ANA.id,
            name: USER_ANA.name,
            email: USER_ANA.email,
            avatarUrl: null,
            role: 'OWNER',
            joinedAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/reports/time`) {
        seenQueries.push(searchParams.toString());
        if (searchParams.get('boardId') === UNKNOWN_BOARD_UUID) {
          return jsonResponse({ code: 'resource.not_found', status: 404 }, 404);
        }
        return jsonResponse(TEAM_REPORT_ALL);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    // Unknown valid UUID in userId -> shows "Pessoa fora da equipe" in Person filter; 404 boardId offers "Limpar filtros"
    const { unmount } = renderApp([
      `/teams/${TEAM_ID}/reports?tab=time&userId=${UNKNOWN_USER_UUID}&boardId=${UNKNOWN_BOARD_UUID}`,
    ]);

    const personTrigger = await screen.findByRole('combobox', { name: 'Pessoa' });
    expect(personTrigger).toHaveTextContent('Pessoa fora da equipe');

    const clearFiltersBtn = await screen.findByRole('button', {
      name: 'Limpar filtros',
    });
    await user.click(clearFiltersBtn);
    expect(await screen.findByText('Total da equipe')).toBeInTheDocument();

    // Rapid From & To edits in the same tick preserve both values
    unmount();
    seenQueries.length = 0;
    renderApp([
      `/teams/${TEAM_ID}/reports?tab=time&period=custom&from=2026-11-01&to=2026-11-30`,
    ]);

    const fromInput = (await screen.findByLabelText('De')) as HTMLInputElement;
    const toInput = screen.getByLabelText('Até') as HTMLInputElement;

    fireEvent.change(fromInput, { target: { value: '2026-10-05' } });
    fireEvent.change(toInput, { target: { value: '2026-10-20' } });

    await waitFor(() => {
      expect(fromInput.value).toBe('2026-10-05');
      expect(toInput.value).toBe('2026-10-20');
      expect(
        seenQueries.some(
          (q) => q.includes('from=2026-10-05') && q.includes('to=2026-10-20'),
        ),
      ).toBe(true);
    });
  });
});
