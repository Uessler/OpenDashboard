import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import type { Board } from '@/features/boards/api/boardsApi';
import type { ProgressReport } from '@/features/reports/api/reportsApi';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import type { TeamHome } from '../api/teamsApi';

const USER_ANA = {
  id: '01950000-0000-7000-8000-000000000001',
  email: 'ana@opendashboard.dev',
  name: 'Ana Silva',
  avatarUrl: null,
  locale: 'pt-BR',
};

const TEAM_ID = '01950000-0000-7000-8000-000000000101';
const BOARD_1_ID = '01950000-0000-7000-8000-000000000301';
const BOARD_2_ID = '01950000-0000-7000-8000-000000000302';

const TEAM_OWNER = {
  id: TEAM_ID,
  name: 'Produto',
  myRole: 'OWNER' as const,
  memberCount: 3,
  createdAt: '2026-12-01T12:00:00Z',
};

const FULL_BOARD_1: Board = {
  id: BOARD_1_ID,
  teamId: TEAM_ID,
  name: 'Sprint 10',
  description: null,
  statuses: [
    {
      id: 'st-todo',
      name: 'A fazer',
      category: 'TODO',
      countsAsDelivery: true,
      position: 'a0',
      version: 0,
    },
    {
      id: 'st-done',
      name: 'Concluído',
      category: 'DONE',
      countsAsDelivery: true,
      position: 'a1',
      version: 0,
    },
  ],
  labels: [],
  version: 0,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
};

const FULL_BOARD_2: Board = {
  ...FULL_BOARD_1,
  id: BOARD_2_ID,
  name: 'Roadmap',
};

const SAMPLE_PROGRESS: ProgressReport = {
  from: '2026-12-07',
  to: '2026-12-10',
  scope: 'TEAM',
  attention: {
    staleDays: 7,
    taskCount: 3,
    stale: { count: 1, tasks: [] },
    overdue: { count: 2, tasks: [] },
    unassigned: { count: 0, tasks: [] },
  },
  deliveries: {
    created: 6,
    delivered: 4,
    reopened: 0,
    openNow: 11,
    weeks: [],
  },
  cycle: {
    measuredCount: 4,
    medianHours: 24,
    p85Hours: 48,
    statuses: [],
  },
  workload: [],
};

const SAMPLE_HOME: TeamHome = {
  myTasks: {
    count: 3,
    tasks: [
      {
        taskId: 'task-12',
        taskNumber: 12,
        taskTitle: 'Publicar release',
        parentNumber: null,
        boardId: BOARD_1_ID,
        boardName: 'Sprint 10',
        statusId: 'st-doing',
        statusName: 'Em andamento',
        started: true,
        priority: 'HIGH',
        dueDate: null,
        finishStatusId: 'st-done',
      },
      {
        taskId: 'task-13',
        taskNumber: 13,
        taskTitle: 'Revisar copy',
        parentNumber: null,
        boardId: BOARD_1_ID,
        boardName: 'Sprint 10',
        statusId: 'st-todo',
        statusName: 'A fazer',
        started: false,
        priority: 'MEDIUM',
        dueDate: null,
        finishStatusId: 'st-done',
      },
      {
        taskId: 'task-14',
        taskNumber: 14,
        taskTitle: 'Sem status final',
        parentNumber: null,
        boardId: BOARD_2_ID,
        boardName: 'Roadmap',
        statusId: 'st-todo',
        statusName: 'A fazer',
        started: false,
        priority: 'LOW',
        dueDate: null,
        finishStatusId: null,
      },
    ],
  },
  unassignedTasks: { count: 0, tasks: [] },
  boards: [
    {
      boardId: BOARD_1_ID,
      name: 'Sprint 10',
      finished: 15,
      inProgress: 8,
      notStarted: 4,
      lastActivityAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    },
    {
      boardId: BOARD_2_ID,
      name: 'Roadmap',
      finished: 0,
      inProgress: 0,
      notStarted: 0,
      lastActivityAt: new Date(Date.now() - 3_600_000).toISOString(),
    },
  ],
  activity: [
    {
      id: 'act-1',
      kind: 'HISTORY',
      actor: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
      at: new Date(Date.now() - 10 * 60_000).toISOString(),
      taskId: 'task-99',
      taskNumber: 99,
      taskTitle: 'Corrigir build',
      boardId: BOARD_1_ID,
      boardName: 'Sprint 10',
      field: 'created',
      oldValue: null,
      newValue: null,
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json',
    },
  });
}

function getRequestInfo(input: RequestInfo | URL, init?: RequestInit) {
  const fullUrl =
    input instanceof Request
      ? new URL(input.url)
      : new URL(input.toString(), 'http://localhost:5173');
  return {
    pathname: fullUrl.pathname,
    method: (input instanceof Request
      ? input.method
      : (init?.method ?? 'GET')
    ).toUpperCase(),
    request: input instanceof Request ? input : null,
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

describe('TeamOverviewPage (Phase 10 Home dashboard)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=test-csrf; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('completes a task, guards double-click, moves focus, supports Undo restoring position, and restores row on error', async () => {
    const user = userEvent.setup();
    let homeData: TeamHome = structuredClone(SAMPLE_HOME);
    let boardTasks = [
      { id: 'task-12', statusId: 'st-doing' },
      { id: 'task-neighbor-b', statusId: 'st-doing' },
      { id: 'task-neighbor-c', statusId: 'st-doing' },
      { id: 'task-13', statusId: 'st-todo' },
    ];
    const movePayloads: Array<{
      taskId: string;
      statusId: string;
      afterTaskId?: string;
      beforeTaskId?: string;
    }> = [];
    let failNextMove = false;
    let resolvePendingMove: (() => void) | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/home`) return jsonResponse(homeData);
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(SAMPLE_PROGRESS);
      }
      if (pathname === `/api/boards/${BOARD_1_ID}/tasks` && method === 'GET') {
        return jsonResponse(boardTasks);
      }
      if (pathname.endsWith('/move') && method === 'POST') {
        const taskId = pathname.split('/')[3]!;
        const body = (await request?.json()) as {
          statusId: string;
          afterTaskId?: string;
          beforeTaskId?: string;
        };
        movePayloads.push({
          taskId,
          statusId: body.statusId,
          ...(body.afterTaskId ? { afterTaskId: body.afterTaskId } : {}),
          ...(body.beforeTaskId ? { beforeTaskId: body.beforeTaskId } : {}),
        });

        if (resolvePendingMove) {
          await new Promise<void>((resolve) => {
            const done = resolvePendingMove;
            resolvePendingMove = null;
            setTimeout(() => {
              done?.();
              resolve();
            }, 30);
          });
        }

        if (failNextMove) {
          failNextMove = false;
          return jsonResponse({ code: 'internal.error', status: 500 }, 500);
        }

        boardTasks = boardTasks.map((item) =>
          item.id === taskId ? { ...item, statusId: body.statusId } : item,
        );

        if (body.statusId === 'st-done') {
          homeData = {
            ...homeData,
            myTasks: {
              count: homeData.myTasks.tasks.length - 1,
              tasks: homeData.myTasks.tasks.filter((t) => t.taskId !== taskId),
            },
          };
        } else {
          homeData = structuredClone(SAMPLE_HOME);
        }

        return jsonResponse({
          id: taskId,
          boardId: BOARD_1_ID,
          number: 12,
          title: 'Publicar release',
          description: null,
          statusId: body.statusId,
          position: 'a0',
          priority: 'HIGH',
          assignee: null,
          dueDate: null,
          labels: [],
          parentId: null,
          parentNumber: null,
          parent: null,
          subtaskCount: 0,
          subtaskDoneCount: 0,
          commentCount: 0,
          attachmentCount: 0,
          creatorId: USER_ANA.id,
          creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          timeSpentMinutes: 0,
          createdAt: '2026-12-01T12:00:00Z',
          updatedAt: '2026-12-10T12:00:00Z',
          version: 1,
        });
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}`]);

    // Greeting uses first name
    expect(await screen.findByRole('heading', { name: 'Olá, Ana' })).toBeInTheDocument();

    // Wait for /home payload to render tasks; finishStatusId=null has NO complete button; priority MEDIUM is hidden
    expect(await screen.findByText('Alta')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Finalizar #14 Sem status final' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Média')).not.toBeInTheDocument();

    // Boards show segmented bar legend and "Sem tarefas" for empty board
    expect(
      screen.getByText('15 finalizadas · 8 em andamento · 4 a fazer'),
    ).toBeInTheDocument();
    expect(screen.getByText('Sem tarefas')).toBeInTheDocument();

    // Double-clicking complete circle sends ONLY ONE POST /move, and hit target is >= 24x24px (h-6 w-6)
    resolvePendingMove = () => {};
    const complete12 = screen.getByRole('button', {
      name: 'Finalizar #12 Publicar release',
    });
    expect(complete12.className).toContain('h-6');
    expect(complete12.className).toContain('w-6');
    await user.dblClick(complete12);

    expect(await screen.findByRole('status')).toHaveTextContent('Tarefa #12 finalizada');
    expect(movePayloads).toEqual([{ taskId: 'task-12', statusId: 'st-done' }]);
    expect(
      screen.queryByRole('button', { name: 'Finalizar #12 Publicar release' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Publicar release')).not.toBeInTheDocument();

    // Focus moved to the next row's complete button (#13)
    const complete13 = screen.getByRole('button', { name: 'Finalizar #13 Revisar copy' });
    expect(complete13).toHaveFocus();

    // Clicking Desfazer moves back to previous statusId WITH original neighbor (beforeTaskId: task-neighbor-b)
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(movePayloads).toHaveLength(2);
      expect(movePayloads[1]).toEqual({
        taskId: 'task-12',
        statusId: 'st-doing',
        beforeTaskId: 'task-neighbor-b',
      });
      expect(screen.getByText('Publicar release')).toBeInTheDocument();
    });

    // Error on complete keeps/restores row and displays alert
    failNextMove = true;
    await user.click(screen.getByRole('button', { name: 'Finalizar #13 Revisar copy' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Revisar copy')).toBeInTheDocument();
  });

  it('handles New task CTA for 0, 1, and 2 boards, and keeps page working when team numbers fail', async () => {
    const user = userEvent.setup();
    let homeData: TeamHome = {
      myTasks: { count: 0, tasks: [] },
      unassignedTasks: { count: 0, tasks: [] },
      boards: [],
      activity: [],
    };
    let progressStatus = 500;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/home`) return jsonResponse(homeData);
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return progressStatus === 200
          ? jsonResponse(SAMPLE_PROGRESS)
          : jsonResponse({ code: 'internal.error', status: 500 }, 500);
      }
      if (pathname === `/api/boards/${BOARD_1_ID}`) return jsonResponse(FULL_BOARD_1);
      if (pathname === `/api/boards/${BOARD_2_ID}`) return jsonResponse(FULL_BOARD_2);
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    // 0 boards: CTA is "Novo quadro", empty tasks says "Nenhuma tarefa pendente.", progress 500 doesn't break page
    const view0 = renderApp([`/teams/${TEAM_ID}`]);
    expect(await screen.findByText('Nenhuma tarefa pendente.')).toBeInTheDocument();
    expect(
      within(screen.getByRole('main')).queryByRole('button', { name: 'Nova tarefa' }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('main')).getAllByRole('button', { name: 'Novo quadro' })
        .length,
    ).toBeGreaterThan(0);
    // Team numbers error alert is isolated inside "Equipe"
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    view0.unmount();

    // 1 board: CTA is "Nova tarefa" and opens CreateTaskDialog directly
    progressStatus = 200;
    homeData = {
      ...SAMPLE_HOME,
      boards: [SAMPLE_HOME.boards[0]!],
    };
    const view1 = renderApp([`/teams/${TEAM_ID}`]);
    const newTaskBtn1 = await screen.findByRole('button', {
      name: 'Nova tarefa',
    });
    // Wait for single board prefetch to land, then click
    await user.click(newTaskBtn1);
    expect(
      await screen.findByRole('heading', { name: 'Nova tarefa' }),
    ).toBeInTheDocument();
    view1.unmount();

    // 2 boards: CTA opens dropdown asking which board, choosing one opens CreateTaskDialog
    homeData = SAMPLE_HOME;
    renderApp([`/teams/${TEAM_ID}`]);
    const newTaskBtn2 = await screen.findByRole('button', {
      name: 'Nova tarefa',
    });
    await user.click(newTaskBtn2);
    expect(await screen.findByText('Selecione o quadro')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Roadmap' }));
    expect(
      await screen.findByRole('heading', { name: 'Nova tarefa' }),
    ).toBeInTheDocument();
  });

  it('handles concurrent completions when the first fails without losing the row or error, and undo followed immediately by another completion', async () => {
    const user = userEvent.setup();
    let homeData: TeamHome = structuredClone(SAMPLE_HOME);
    let boardTasks = [
      { id: 'task-12', statusId: 'st-doing' },
      { id: 'task-13', statusId: 'st-todo' },
    ];

    let releaseTask12Move: (() => void) | null = null;
    let releaseUndo12Move: (() => void) | null = null;
    let phase: 'concurrent_fail' | 'undo_then_complete' = 'concurrent_fail';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/home`) return jsonResponse(homeData);
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(SAMPLE_PROGRESS);
      }
      if (pathname === `/api/boards/${BOARD_1_ID}/tasks` && method === 'GET') {
        return jsonResponse(boardTasks);
      }
      if (pathname.endsWith('/move') && method === 'POST') {
        const taskId = pathname.split('/')[3]!;
        const body = (await request?.json()) as { statusId: string };

        if (phase === 'concurrent_fail' && taskId === 'task-12') {
          await new Promise<void>((resolve) => {
            releaseTask12Move = resolve;
          });
          return jsonResponse({ code: 'internal.error', status: 500 }, 500);
        }

        if (
          phase === 'undo_then_complete' &&
          taskId === 'task-12' &&
          body.statusId === 'st-doing'
        ) {
          await new Promise<void>((resolve) => {
            releaseUndo12Move = resolve;
          });
        }

        boardTasks = boardTasks.map((item) =>
          item.id === taskId ? { ...item, statusId: body.statusId } : item,
        );
        if (body.statusId === 'st-done') {
          homeData = {
            ...homeData,
            myTasks: {
              count: homeData.myTasks.tasks.length - 1,
              tasks: homeData.myTasks.tasks.filter((t) => t.taskId !== taskId),
            },
          };
        } else {
          const restored = SAMPLE_HOME.myTasks.tasks.find((t) => t.taskId === taskId)!;
          homeData = {
            ...homeData,
            myTasks: {
              count: homeData.myTasks.tasks.length + 1,
              tasks: [restored, ...homeData.myTasks.tasks],
            },
          };
        }

        return jsonResponse({
          id: taskId,
          boardId: BOARD_1_ID,
          number: taskId === 'task-12' ? 12 : 13,
          title: taskId === 'task-12' ? 'Publicar release' : 'Revisar copy',
          description: null,
          statusId: body.statusId,
          position: 'a0',
          priority: 'HIGH',
          assignee: null,
          dueDate: null,
          labels: [],
          parentId: null,
          parentNumber: null,
          parent: null,
          subtaskCount: 0,
          subtaskDoneCount: 0,
          commentCount: 0,
          attachmentCount: 0,
          creatorId: USER_ANA.id,
          creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          timeSpentMinutes: 0,
          createdAt: '2026-12-01T12:00:00Z',
          updatedAt: '2026-12-10T12:00:00Z',
          version: 1,
        });
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    const view = renderApp([`/teams/${TEAM_ID}`]);
    const btn12 = await screen.findByRole('button', {
      name: 'Finalizar #12 Publicar release',
    });
    const btn13 = screen.getByRole('button', { name: 'Finalizar #13 Revisar copy' });

    // Start #12 (stays pending & will fail) and immediately complete #13 (succeeds fast)
    await user.click(btn12);
    await user.click(btn13);
    expect(await screen.findByRole('status')).toHaveTextContent('Tarefa #13 finalizada');

    // Now #12 fails: error alert MUST appear and #12 MUST become visible & enabled again
    await waitFor(() => {
      expect(releaseTask12Move).not.toBeNull();
    });
    releaseTask12Move!();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => {
      const recovered12 = screen.getByRole('button', {
        name: 'Finalizar #12 Publicar release',
      });
      expect(recovered12).toBeEnabled();
    });
    view.unmount();

    // Part 2: Undo #12 and immediately complete #13 -> #12 returns and #13's Desfazer is NOT stuck disabled
    phase = 'undo_then_complete';
    homeData = structuredClone(SAMPLE_HOME);
    boardTasks = [
      { id: 'task-12', statusId: 'st-doing' },
      { id: 'task-13', statusId: 'st-todo' },
    ];
    renderApp([`/teams/${TEAM_ID}`]);

    await user.click(
      await screen.findByRole('button', { name: 'Finalizar #12 Publicar release' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Tarefa #12 finalizada');

    // Click Desfazer on #12 (stays pending), immediately complete #13
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await user.click(screen.getByRole('button', { name: 'Finalizar #13 Revisar copy' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Tarefa #13 finalizada');
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeEnabled();

    await waitFor(() => {
      expect(releaseUndo12Move).not.toBeNull();
    });
    releaseUndo12Move!();
    expect(await screen.findByText('Publicar release')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeEnabled();
  });

  it('closes RenameTeamDialog on save without remounting and shows updated team name', async () => {
    const user = userEvent.setup();
    let currentTeam = { ...TEAM_OWNER };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') return jsonResponse([currentTeam]);
      if (pathname === `/api/teams/${TEAM_ID}` && method === 'GET') {
        return jsonResponse(currentTeam);
      }
      if (pathname === `/api/teams/${TEAM_ID}` && method === 'PATCH') {
        const body = (await request?.json()) as { name: string };
        currentTeam = { ...currentTeam, name: body.name };
        return jsonResponse(currentTeam);
      }
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/home`) return jsonResponse(SAMPLE_HOME);
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(SAMPLE_PROGRESS);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}`]);

    const renameTrigger = await screen.findByRole('button', { name: 'Renomear equipe' });
    await user.click(renameTrigger);

    const dialog = await screen.findByRole('dialog');
    const nameInput = within(dialog).getByLabelText('Nome da equipe');
    await user.clear(nameInput);
    await user.type(nameInput, 'Produto Core');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      within(screen.getByRole('main')).getByText('Produto Core'),
    ).toBeInTheDocument();
  });

  it('blocks Undo with conflict alert and reloads Home if task was moved elsewhere, and shows externally reopened task', async () => {
    const user = userEvent.setup();
    let homeData: TeamHome = structuredClone(SAMPLE_HOME);
    let boardTasks = [
      { id: 'task-12', statusId: 'st-doing' },
      { id: 'task-13', statusId: 'st-todo' },
    ];
    const movePayloads: Array<{ taskId: string; statusId: string }> = [];
    let homeFetchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/home`) {
        homeFetchCount += 1;
        return jsonResponse(homeData);
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(SAMPLE_PROGRESS);
      }
      if (pathname === `/api/boards/${BOARD_1_ID}/tasks` && method === 'GET') {
        return jsonResponse(boardTasks);
      }
      if (pathname.endsWith('/move') && method === 'POST') {
        const taskId = pathname.split('/')[3]!;
        const body = (await request?.json()) as { statusId: string };
        movePayloads.push({ taskId, statusId: body.statusId });
        boardTasks = boardTasks.map((item) =>
          item.id === taskId ? { ...item, statusId: body.statusId } : item,
        );
        homeData = {
          ...homeData,
          myTasks: {
            count: homeData.myTasks.tasks.length - 1,
            tasks: homeData.myTasks.tasks.filter((t) => t.taskId !== taskId),
          },
        };
        return jsonResponse({
          id: taskId,
          boardId: BOARD_1_ID,
          number: 12,
          title: 'Publicar release',
          description: null,
          statusId: body.statusId,
          position: 'a0',
          priority: 'HIGH',
          assignee: null,
          dueDate: null,
          labels: [],
          parentId: null,
          parentNumber: null,
          parent: null,
          subtaskCount: 0,
          subtaskDoneCount: 0,
          commentCount: 0,
          attachmentCount: 0,
          creatorId: USER_ANA.id,
          creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          timeSpentMinutes: 0,
          createdAt: '2026-12-01T12:00:00Z',
          updatedAt: '2026-12-10T12:00:00Z',
          version: 1,
        });
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}`]);

    await user.click(
      await screen.findByRole('button', { name: 'Finalizar #12 Publicar release' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Tarefa #12 finalizada');
    expect(movePayloads).toHaveLength(1);

    // Someone else reopens #12 externally (moves it out of st-done)
    boardTasks = boardTasks.map((item) =>
      item.id === 'task-12' ? { ...item, statusId: 'st-todo' } : item,
    );
    homeData = structuredClone(SAMPLE_HOME);
    const fetchesBeforeUndo = homeFetchCount;

    // Clicking Desfazer must NOT POST /move, must show conflict alert, and must reload /home so #12 reappears
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Outra pessoa alterou este item. Suas alterações não foram salvas.',
    );
    expect(movePayloads).toHaveLength(1);
    await waitFor(() => {
      expect(homeFetchCount).toBeGreaterThan(fetchesBeforeUndo);
      expect(screen.getByText('Publicar release')).toBeInTheDocument();
    });
  });

  it('supports Phase 10.1 filters with counts, auto-resets emptied filter to Todas, hides board name for 1 board, and paginates at 20', async () => {
    const user = userEvent.setup();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayIso = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

    const tasks22: TeamHome['myTasks']['tasks'] = [
      {
        taskId: 'task-ov',
        taskNumber: 1,
        taskTitle: 'Tarefa atrasada única',
        parentNumber: null,
        boardId: BOARD_1_ID,
        boardName: 'Sprint 10',
        statusId: 'st-doing',
        statusName: 'Em revisão',
        started: true,
        priority: 'HIGH',
        dueDate: yesterdayIso,
        finishStatusId: 'st-done',
      },
      ...Array.from({ length: 21 }, (_, idx) => ({
        taskId: `task-todo-${idx + 2}`,
        taskNumber: idx + 2,
        taskTitle: `Tarefa pendente ${idx + 2}`,
        parentNumber: null,
        boardId: BOARD_1_ID,
        boardName: 'Sprint 10',
        statusId: 'st-todo',
        statusName: 'Backlog',
        started: false,
        priority: 'MEDIUM' as const,
        dueDate: null,
        finishStatusId: 'st-done',
      })),
    ];

    let homeData: TeamHome = {
      myTasks: { count: tasks22.length, tasks: tasks22 },
      unassignedTasks: { count: 0, tasks: [] },
      boards: [SAMPLE_HOME.boards[0]!],
      activity: [],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/home`) return jsonResponse(homeData);
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(SAMPLE_PROGRESS);
      }
      if (pathname === `/api/boards/${BOARD_1_ID}/tasks` && method === 'GET') {
        return jsonResponse([{ id: 'task-ov', statusId: 'st-doing' }]);
      }
      if (pathname.endsWith('/move') && method === 'POST') {
        const taskId = pathname.split('/')[3]!;
        const body = (await request?.json()) as { statusId: string };
        homeData = {
          ...homeData,
          myTasks: {
            count: homeData.myTasks.tasks.length - 1,
            tasks: homeData.myTasks.tasks.filter((t) => t.taskId !== taskId),
          },
        };
        return jsonResponse({
          id: taskId,
          boardId: BOARD_1_ID,
          number: 1,
          title: 'Tarefa atrasada única',
          description: null,
          statusId: body.statusId,
          position: 'a0',
          priority: 'HIGH',
          assignee: null,
          dueDate: yesterdayIso,
          labels: [],
          parentId: null,
          parentNumber: null,
          parent: null,
          subtaskCount: 0,
          subtaskDoneCount: 0,
          commentCount: 0,
          attachmentCount: 0,
          creatorId: USER_ANA.id,
          creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          timeSpentMinutes: 0,
          createdAt: '2026-12-01T12:00:00Z',
          updatedAt: '2026-12-10T12:00:00Z',
          version: 1,
        });
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}`]);

    expect(await screen.findByText('Tarefa atrasada única')).toBeInTheDocument();

    // Status name appears; board name does NOT appear inside My Tasks rows when all tasks are from 1 board
    const myTasksCard = screen
      .getByRole('heading', { name: 'Minhas tarefas' })
      .closest('div[data-slot="card"], .rounded-xl') as HTMLElement;
    expect(within(myTasksCard).getByText('Em revisão')).toBeInTheDocument();
    expect(within(myTasksCard).queryByText('Sprint 10')).not.toBeInTheDocument();

    // Pagination limit is 20: item 20 visible, item 21 hidden until "Ver mais"
    expect(within(myTasksCard).getByText('Tarefa pendente 20')).toBeInTheDocument();
    expect(within(myTasksCard).queryByText('Tarefa pendente 21')).not.toBeInTheDocument();
    await user.click(within(myTasksCard).getByRole('button', { name: 'Ver mais' }));
    expect(within(myTasksCard).getByText('Tarefa pendente 22')).toBeInTheDocument();

    // Filters show accurate counts; selecting Atrasadas filters list; finishing last overdue returns to Minhas
    const filterGroup = within(myTasksCard).getByRole('group', {
      name: 'Filtrar minhas tarefas',
    });
    const allBtn = within(filterGroup).getByRole('button', { name: /Minhas\s*22/ });
    const overdueBtn = within(filterGroup).getByRole('button', {
      name: /Atrasadas\s*1/,
    });
    expect(allBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(overdueBtn);
    expect(overdueBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(myTasksCard).queryByText('Tarefa pendente 2')).not.toBeInTheDocument();

    await user.click(
      within(myTasksCard).getByRole('button', {
        name: 'Finalizar #1 Tarefa atrasada única',
      }),
    );

    // Filter "Atrasadas" emptied -> disappears and active filter falls back to "Minhas"
    await waitFor(() => {
      expect(
        within(filterGroup).queryByRole('button', { name: /Atrasadas/ }),
      ).not.toBeInTheDocument();
      expect(
        within(filterGroup).getByRole('button', { name: /Minhas\s*21/ }),
      ).toHaveAttribute('aria-pressed', 'true');
      expect(within(myTasksCard).getByText('Tarefa pendente 2')).toBeInTheDocument();
    });
  });

  it('renders Sem responsável without finish circle, assigns task to me (GET + PATCH with version), and handles 409 conflict', async () => {
    const user = userEvent.setup();
    const unassignedTask: TeamHome['myTasks']['tasks'][number] = {
      taskId: 'task-un-21',
      taskNumber: 21,
      taskTitle: 'Ajustar filtro',
      parentNumber: null,
      boardId: BOARD_2_ID,
      boardName: 'Roadmap',
      statusId: 'st-todo',
      statusName: 'A fazer',
      started: false,
      priority: 'HIGH',
      dueDate: null,
      finishStatusId: 'st-done',
    };

    let homeData: TeamHome = {
      myTasks: { count: 1, tasks: [SAMPLE_HOME.myTasks.tasks[0]!] },
      unassignedTasks: { count: 1, tasks: [unassignedTask] },
      boards: SAMPLE_HOME.boards,
      activity: [],
    };

    let patchStatus = 200;
    const patchPayloads: Array<{ assigneeId?: string | null; version: number }> = [];
    let homeFetchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/home`) {
        homeFetchCount += 1;
        return jsonResponse(homeData);
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse(SAMPLE_PROGRESS);
      }
      if (pathname === '/api/tasks/task-un-21' && method === 'GET') {
        return jsonResponse({
          id: 'task-un-21',
          boardId: BOARD_2_ID,
          number: 21,
          title: 'Ajustar filtro',
          description: null,
          statusId: 'st-todo',
          position: 'a0',
          priority: 'HIGH',
          assignee: null,
          dueDate: null,
          labels: [],
          parentId: null,
          parentNumber: null,
          parent: null,
          subtaskCount: 0,
          subtaskDoneCount: 0,
          commentCount: 0,
          attachmentCount: 0,
          creatorId: USER_ANA.id,
          creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          timeSpentMinutes: 0,
          createdAt: '2026-12-01T12:00:00Z',
          updatedAt: '2026-12-10T12:00:00Z',
          version: 7,
        });
      }
      if (pathname === '/api/tasks/task-un-21' && method === 'PATCH') {
        const body = (await request?.json()) as {
          assigneeId?: string | null;
          version: number;
        };
        patchPayloads.push(body);
        if (patchStatus === 409) {
          return jsonResponse({ code: 'task.version_conflict', status: 409 }, 409);
        }
        homeData = {
          ...homeData,
          myTasks: {
            count: 2,
            tasks: [...homeData.myTasks.tasks, unassignedTask],
          },
          unassignedTasks: { count: 0, tasks: [] },
        };
        return jsonResponse({
          id: 'task-un-21',
          boardId: BOARD_2_ID,
          number: 21,
          title: 'Ajustar filtro',
          description: null,
          statusId: 'st-todo',
          position: 'a0',
          priority: 'HIGH',
          assignee: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          dueDate: null,
          labels: [],
          parentId: null,
          parentNumber: null,
          parent: null,
          subtaskCount: 0,
          subtaskDoneCount: 0,
          commentCount: 0,
          attachmentCount: 0,
          creatorId: USER_ANA.id,
          creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          timeSpentMinutes: 0,
          createdAt: '2026-12-01T12:00:00Z',
          updatedAt: '2026-12-10T12:00:00Z',
          version: 8,
        });
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    const view = renderApp([`/teams/${TEAM_ID}`]);

    // Unassigned tasks only show in their own tab: link to task, NO finish circle, and WCAG-compliant button
    const unassignedTab = await screen.findByRole('button', {
      name: 'Sem responsável 1',
    });
    expect(screen.queryByText('Ajustar filtro')).not.toBeInTheDocument();
    await user.click(unassignedTab);
    expect(unassignedTab).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: '#21 Ajustar filtro' })).toHaveAttribute(
      'href',
      `/teams/${TEAM_ID}/boards/${BOARD_2_ID}/tasks/task-un-21`,
    );
    expect(
      screen.queryByRole('button', { name: 'Finalizar #21 Ajustar filtro' }),
    ).not.toBeInTheDocument();

    const assignBtn = screen.getByRole('button', {
      name: 'Atribuir a mim #21 Ajustar filtro',
    });

    // 409 conflict shows alert and reloads /home
    patchStatus = 409;
    const fetchesBeforeConflict = homeFetchCount;
    await user.click(assignBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Outra pessoa alterou este item. Suas alterações não foram salvas.',
    );
    expect(patchPayloads[0]).toEqual({ assigneeId: USER_ANA.id, version: 7 });
    await waitFor(() => {
      expect(homeFetchCount).toBeGreaterThan(fetchesBeforeConflict);
    });

    // Success moves task to top list, removes the emptied Sem responsável tab, and moves focus sensibly
    patchStatus = 200;
    await user.click(assignBtn);
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: /^Sem responsável/ }),
      ).not.toBeInTheDocument();
      const movedFinishBtn = screen.getByRole('button', {
        name: 'Finalizar #21 Ajustar filtro',
      });
      expect(movedFinishBtn).toBeInTheDocument();
      expect(movedFinishBtn).toHaveFocus();
    });
    expect(patchPayloads[1]).toEqual({ assigneeId: USER_ANA.id, version: 7 });
    view.unmount();
  });
});
