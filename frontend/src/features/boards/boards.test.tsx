import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import type { Task, TaskSummary } from '@/features/tasks/api/tasksApi';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import type { Board, BoardSummary } from './api/boardsApi';
import { KanbanView } from './components/KanbanView';
import { useMoveTask } from '@/features/tasks/api/tasksApi';

const OWNER_USER = {
  id: '01950000-0000-7000-8000-000000000001',
  email: 'ada@opendashboard.dev',
  name: 'Ada Lovelace',
  avatarUrl: null,
  locale: 'pt-BR',
};

const TEAM_ID = '01950000-0000-7000-8000-000000000101';
const BOARD_ID = '01950000-0000-7000-8000-000000000301';

const TEAM_OWNER = {
  id: TEAM_ID,
  name: 'Produto',
  myRole: 'OWNER' as const,
  memberCount: 2,
  createdAt: '2026-12-01T12:00:00Z',
};

const TEAM_MEMBER = {
  ...TEAM_OWNER,
  myRole: 'MEMBER' as const,
};

const STATUS_TODO = {
  id: '01950000-0000-7000-8000-000000000401',
  name: 'A fazer',
  category: 'TODO' as const,
  countsAsDelivery: true,
  position: 'a0',
  version: 0,
};

const STATUS_DOING = {
  id: '01950000-0000-7000-8000-000000000402',
  name: 'Em andamento',
  category: 'IN_PROGRESS' as const,
  countsAsDelivery: true,
  position: 'a1',
  version: 0,
};

const STATUS_DONE = {
  id: '01950000-0000-7000-8000-000000000403',
  name: 'Concluído',
  category: 'DONE' as const,
  countsAsDelivery: true,
  position: 'a2',
  version: 0,
};

const LABEL_BUG = {
  id: '01950000-0000-7000-8000-000000000501',
  name: 'Bug',
  color: 'red' as const,
};

const BASE_BOARD: Board = {
  id: BOARD_ID,
  teamId: TEAM_ID,
  name: 'Sprint 1',
  description: 'Entregas do núcleo',
  statuses: [STATUS_TODO, STATUS_DOING, STATUS_DONE],
  labels: [LABEL_BUG],
  version: 0,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
};

const TASK_1_SUMMARY: TaskSummary = {
  id: '01950000-0000-7000-8000-000000000601',
  number: 1,
  title: 'Configurar proxy reverso',
  statusId: STATUS_TODO.id,
  position: 'a0',
  priority: 'HIGH',
  assignee: { id: OWNER_USER.id, name: OWNER_USER.name, avatarUrl: null },
  dueDate: '2026-01-01',
  labels: [LABEL_BUG],
  parentId: null,
  parentNumber: null,
  subtaskCount: 0,
  subtaskDoneCount: 0,
  commentCount: 0,
  attachmentCount: 0,
  creatorId: OWNER_USER.id,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
  version: 1,
};

const TASK_2_SUMMARY: TaskSummary = {
  id: '01950000-0000-7000-8000-000000000602',
  number: 2,
  title: 'Revisar tipografia',
  statusId: STATUS_DOING.id,
  position: 'a0',
  priority: 'LOW',
  assignee: null,
  dueDate: null,
  labels: [],
  parentId: null,
  parentNumber: null,
  subtaskCount: 0,
  subtaskDoneCount: 0,
  commentCount: 0,
  attachmentCount: 0,
  creatorId: OWNER_USER.id,
  createdAt: '2026-12-01T13:00:00Z',
  updatedAt: '2026-12-03T10:00:00Z',
  version: 0,
};

const TASK_1_DETAIL: Task = {
  ...TASK_1_SUMMARY,
  boardId: BOARD_ID,
  parent: null,
  description: 'Validar headers xfwd no proxy.',
  creator: { id: OWNER_USER.id, name: OWNER_USER.name, avatarUrl: null },
  timeSpentMinutes: 0,
};

function jsonResponse(body: unknown, status = 200) {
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
    searchParams: fullUrl.searchParams,
    method: input instanceof Request ? input.method : (init?.method ?? 'GET'),
    request: input instanceof Request ? input : null,
  };
}

function renderApp(initialEntries: string[] = ['/']) {
  const queryClient = createAppQueryClient();
  queryClient.setDefaultOptions({
    queries: {
      ...queryClient.getDefaultOptions().queries,
      retryDelay: 0,
    },
  });
  return {
    queryClient,
    ...render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>
          <AppRoutes showDevLogin />
        </MemoryRouter>
      </AppProviders>,
    ),
  };
}

describe('Phase 2: boards, kanban, list, filters, task drawer, and settings', () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=test-csrf; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists boards on team home, creates a board, and hides delete action for MEMBER', async () => {
    const user = userEvent.setup();
    const boards: BoardSummary[] = [
      {
        id: BOARD_ID,
        name: 'Sprint 1',
        taskCount: 2,
        updatedAt: '2026-12-02T12:00:00Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(OWNER_USER);
      if (pathname === '/api/teams') return jsonResponse([TEAM_MEMBER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_MEMBER);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/boards` && method === 'GET') {
        return jsonResponse(boards);
      }
      if (pathname === `/api/teams/${TEAM_ID}/home` && method === 'GET') {
        return jsonResponse({
          myTasks: { count: 0, tasks: [] },
          boards: boards.map((b) => ({
            boardId: b.id,
            name: b.name,
            finished: 0,
            inProgress: 1,
            notStarted: 1,
            lastActivityAt: b.updatedAt,
          })),
          activity: [],
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress` && method === 'GET') {
        return jsonResponse({
          from: '2026-12-07',
          to: '2026-12-10',
          scope: 'SELF',
          attention: {
            staleDays: 7,
            taskCount: 0,
            stale: { count: 0, tasks: [] },
            overdue: { count: 0, tasks: [] },
            unassigned: { count: 0, tasks: [] },
          },
          deliveries: { created: 0, delivered: 0, reopened: 0, openNow: 2, weeks: [] },
          cycle: { measuredCount: 0, medianHours: null, p85Hours: null, statuses: [] },
          workload: [],
        });
      }
      if (pathname === `/api/boards/${BOARD_ID}` && method === 'GET') {
        return jsonResponse(BASE_BOARD);
      }
      if (pathname === `/api/teams/${TEAM_ID}/boards` && method === 'POST') {
        const body = (await request?.json()) as { name: string };
        const created: Board = {
          ...BASE_BOARD,
          id: '01950000-0000-7000-8000-000000000399',
          name: body.name,
        };
        boards.push({
          id: created.id,
          name: created.name,
          taskCount: 0,
          updatedAt: created.updatedAt,
        });
        return jsonResponse(created, 201);
      }
      if (pathname === '/api/boards/01950000-0000-7000-8000-000000000399') {
        return jsonResponse({
          ...BASE_BOARD,
          id: '01950000-0000-7000-8000-000000000399',
          name: 'Roadmap Q1',
        });
      }
      if (pathname === '/api/boards/01950000-0000-7000-8000-000000000399/tasks') {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}`]);

    expect(await screen.findByRole('heading', { name: 'Sprint 1' })).toBeInTheDocument();

    // MEMBER sees Rename but NOT Delete in board actions menu
    await user.click(screen.getByRole('button', { name: 'Ações do quadro Sprint 1' }));
    expect(await screen.findByRole('menuitem', { name: 'Editar' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Excluir' })).toBeNull();
    await user.keyboard('{Escape}');

    // Create a new board -> opens board workspace with 3 default columns
    await user.click(
      within(screen.getByRole('main')).getByRole('button', { name: 'Novo quadro' }),
    );
    await user.type(await screen.findByLabelText('Nome do quadro'), 'Roadmap Q1');
    await user.click(screen.getByRole('button', { name: 'Criar quadro' }));

    expect(
      await screen.findByRole('heading', { name: 'Roadmap Q1' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('region', { name: 'Coluna A fazer' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Coluna Em andamento' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Coluna Concluído' })).toBeInTheDocument();
  });

  it('supports quick-create, URL filters preserved across board/list views, and list sorting', async () => {
    const user = userEvent.setup();
    let tasks: TaskSummary[] = [TASK_1_SUMMARY, TASK_2_SUMMARY];
    let lastTasksQuery = '';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, searchParams, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(OWNER_USER);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) {
        return jsonResponse([
          {
            userId: OWNER_USER.id,
            name: OWNER_USER.name,
            email: OWNER_USER.email,
            avatarUrl: null,
            role: 'OWNER',
            joinedAt: '2026-12-01T12:00:00Z',
          },
        ]);
      }
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'GET') {
        lastTasksQuery = searchParams.toString();
        const priorities = searchParams.getAll('priority');
        const filtered =
          priorities.length > 0
            ? tasks.filter((item) => priorities.includes(item.priority))
            : tasks;
        return jsonResponse(filtered);
      }
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'POST') {
        const body = (await request?.json()) as {
          title: string;
          statusId: string;
          priority: 'MEDIUM';
        };
        const created: Task = {
          id: '01950000-0000-7000-8000-000000000603',
          boardId: BOARD_ID,
          number: 3,
          title: body.title,
          description: null,
          statusId: body.statusId,
          position: 'a1',
          priority: body.priority,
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
          creatorId: OWNER_USER.id,
          creator: { id: OWNER_USER.id, name: OWNER_USER.name, avatarUrl: null },
          timeSpentMinutes: 0,
          createdAt: '2026-12-03T12:00:00Z',
          updatedAt: '2026-12-03T12:00:00Z',
          version: 0,
        };
        tasks = [...tasks, created];
        return jsonResponse(created, 201);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}`]);

    expect(
      await screen.findByRole('button', { name: 'Configurar proxy reverso' }),
    ).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();

    // Quick-create inside "A fazer" column
    const todoColumn = screen.getByRole('region', { name: 'Coluna A fazer' });
    await user.click(
      within(todoColumn).getByRole('button', { name: 'Adicionar tarefa' }),
    );
    await user.type(
      within(todoColumn).getByLabelText('Título da nova tarefa em A fazer'),
      'Documentar API',
    );
    await user.click(within(todoColumn).getByRole('button', { name: 'Adicionar' }));

    expect(
      await screen.findByRole('button', { name: 'Documentar API' }),
    ).toBeInTheDocument();

    // Filter by Priority = Alta -> updates query and filters cards
    await user.click(screen.getByRole('button', { name: 'Prioridade' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Alta' }));

    await waitFor(() => {
      expect(lastTasksQuery).toContain('priority=HIGH');
      expect(
        screen.queryByRole('button', { name: 'Revisar tipografia' }),
      ).not.toBeInTheDocument();
    });

    // Switch to List view -> filter stays active!
    await user.click(screen.getByRole('button', { name: 'Lista' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Configurar proxy reverso')).toBeInTheDocument();
    expect(screen.queryByText('Revisar tipografia')).not.toBeInTheDocument();

    // Clear filters -> all tasks appear in list and can be sorted by title
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(await screen.findByText('Revisar tipografia')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ordenar por Título' }));
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Configurar proxy reverso');
  });

  it('opens task detail drawer via ?task=<id>, handles 409 conflict + reload, and deletes task', async () => {
    const user = userEvent.setup();
    let currentTask: Task = { ...TASK_1_DETAIL };
    let patchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(OWNER_USER);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([TASK_1_SUMMARY, TASK_2_SUMMARY]);
      }
      if (pathname === `/api/tasks/${TASK_1_DETAIL.id}` && method === 'GET') {
        return jsonResponse(currentTask);
      }
      if (
        pathname === `/api/tasks/${TASK_1_DETAIL.id}/time-entries` &&
        method === 'GET'
      ) {
        return jsonResponse({
          entries: [],
          ownMinutes: 0,
          subtaskMinutes: 0,
          totalMinutes: 0,
        });
      }
      if (
        (pathname === `/api/tasks/${TASK_1_DETAIL.id}/subtasks` ||
          pathname === `/api/tasks/${TASK_1_DETAIL.id}/attachments` ||
          pathname === `/api/tasks/${TASK_1_DETAIL.id}/comments` ||
          pathname === `/api/tasks/${TASK_1_DETAIL.id}/hooks` ||
          pathname === `/api/tasks/${TASK_1_DETAIL.id}/history`) &&
        method === 'GET'
      ) {
        return jsonResponse([]);
      }
      if (pathname === `/api/tasks/${TASK_1_DETAIL.id}` && method === 'PATCH') {
        patchCount += 1;
        const body = (await request?.json()) as {
          title?: string;
          labelIds?: string[];
          version: number;
        };
        if (patchCount === 1) {
          currentTask = {
            ...currentTask,
            title: 'Título atualizado por outro colega',
            version: 2,
          };
          return jsonResponse({ code: 'task.version_conflict', status: 409 }, 409);
        }
        expect(body.version).toBe(2);
        currentTask = {
          ...currentTask,
          title: body.title ?? currentTask.title,
          labels: body.labelIds
            ? BASE_BOARD.labels.filter((l) => body.labelIds!.includes(l.id))
            : currentTask.labels,
          version: 3,
        };
        return jsonResponse(currentTask);
      }
      if (pathname === `/api/tasks/${TASK_1_DETAIL.id}` && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_1_DETAIL.id}`]);

    const titleInput = (await screen.findByLabelText('Título')) as HTMLInputElement;
    expect(titleInput.value).toBe('Configurar proxy reverso');

    // Edit title -> triggers 409 ConflictDialog showing attempted text and preserving draft
    await user.clear(titleInput);
    await user.type(titleInput, 'Minha edição local');
    await user.tab();

    expect(await screen.findByText('Conflito de edição')).toBeInTheDocument();
    expect(screen.getByText('Minha edição local')).toBeInTheDocument();

    // Clicking Reload fetches version 2 and updates input to colleague's title
    await user.click(screen.getByRole('button', { name: 'Recarregar' }));

    await waitFor(() => {
      expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe(
        'Título atualizado por outro colega',
      );
    });
    expect(screen.queryByText('Conflito de edição')).not.toBeInTheDocument();

    // Toggling a label preserves an unsaved description draft (no remount on version bump)
    await user.click(screen.getByRole('button', { name: 'Editar descrição' }));
    const descInput = screen.getByLabelText('Descrição') as HTMLTextAreaElement;
    await user.type(descInput, ' Rascunho local');
    await user.click(screen.getByRole('checkbox', { name: 'Bug' }));
    await waitFor(() => {
      expect(descInput.value).toContain('Rascunho local');
    });

    // Delete task -> closes drawer
    await user.click(screen.getByRole('button', { name: 'Excluir tarefa' }));
    const confirmButtons = await screen.findAllByRole('button', {
      name: 'Excluir tarefa',
    });
    await user.click(confirmButtons[confirmButtons.length - 1]!);

    await waitFor(() => {
      expect(screen.queryByText('Conflito de edição')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Título')).not.toBeInTheDocument();
    });
  });

  it('rolls back optimistic kanban move when POST /api/tasks/:id/move fails', async () => {
    const queryClient = createAppQueryClient();
    const tasksKey = ['boards', BOARD_ID, 'tasks', ''];
    queryClient.setQueryData<TaskSummary[]>(tasksKey, [TASK_1_SUMMARY, TASK_2_SUMMARY]);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method } = getRequestInfo(input, init);
      if (pathname === `/api/tasks/${TASK_1_SUMMARY.id}/move` && method === 'POST') {
        return jsonResponse({ code: 'task.invalid_position', status: 400 }, 400);
      }
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'GET') {
        return jsonResponse([TASK_1_SUMMARY, TASK_2_SUMMARY]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    function MoveHarness() {
      const moveTask = useMoveTask(BOARD_ID, [
        STATUS_TODO.id,
        STATUS_DOING.id,
        STATUS_DONE.id,
      ]);
      const tasks = queryClient.getQueryData<TaskSummary[]>(tasksKey) ?? [];

      return (
        <div>
          <button
            type="button"
            onClick={() =>
              moveTask.mutate({
                taskId: TASK_1_SUMMARY.id,
                statusId: STATUS_DONE.id,
                targetIndex: 0,
              })
            }
          >
            Trigger Move
          </button>
          <KanbanView
            boardId={BOARD_ID}
            statuses={[STATUS_TODO, STATUS_DOING, STATUS_DONE]}
            tasks={tasks}
            moveError={moveTask.error}
            isCreatingTask={false}
            onDismissMoveError={() => moveTask.reset()}
            onSelectTask={() => {}}
            onMoveTask={(m) => moveTask.mutate(m)}
            onQuickCreate={() => {}}
          />
        </div>
      );
    }

    const user = userEvent.setup();
    render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter>
          <MoveHarness />
        </MemoryRouter>
      </AppProviders>,
    );

    await user.click(screen.getByRole('button', { name: 'Trigger Move' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível mover a tarefa. Recarregue o quadro.',
    );

    // Rolled back: task 1 is still in "A fazer"
    const todoColumn = screen.getByRole('region', { name: 'Coluna A fazer' });
    expect(within(todoColumn).getByText('Configurar proxy reverso')).toBeInTheDocument();
  });

  it('manages statuses and labels on /settings including status.not_empty and label.duplicate_name errors', async () => {
    const user = userEvent.setup();
    let boardState: Board = {
      ...BASE_BOARD,
      statuses: [...BASE_BOARD.statuses],
      labels: [...BASE_BOARD.labels],
    };
    const createdStatusPayloads: Array<{
      name: string;
      category: 'TODO' | 'IN_PROGRESS' | 'DONE';
    }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(OWNER_USER);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}` && method === 'GET') {
        return jsonResponse(boardState);
      }
      if (pathname === `/api/boards/${BOARD_ID}/statuses` && method === 'POST') {
        const body = (await request?.json()) as {
          name: string;
          category: 'TODO' | 'IN_PROGRESS' | 'DONE';
        };
        createdStatusPayloads.push(body);
        const created = {
          id: '01950000-0000-7000-8000-000000000499',
          name: body.name,
          category: body.category,
          countsAsDelivery: true,
          position: 'a3',
          version: 0,
        };
        boardState = { ...boardState, statuses: [...boardState.statuses, created] };
        return jsonResponse(created, 201);
      }
      if (pathname === `/api/boards/${BOARD_ID}/status-order` && method === 'PUT') {
        const body = (await request?.json()) as { statusIds: string[] };
        const byId = new Map(boardState.statuses.map((s) => [s.id, s]));
        boardState = {
          ...boardState,
          statuses: body.statusIds.map((id) => byId.get(id)!),
        };
        return jsonResponse(boardState.statuses);
      }
      if (pathname === `/api/statuses/${STATUS_TODO.id}` && method === 'DELETE') {
        return jsonResponse({ code: 'status.not_empty', status: 409 }, 409);
      }
      if (pathname.startsWith('/api/statuses/') && method === 'PATCH') {
        const statusId = pathname.split('/').pop()!;
        const body = (await request?.json()) as {
          name?: string;
          category?: 'TODO' | 'IN_PROGRESS' | 'DONE';
          version: number;
        };
        const updated = boardState.statuses.find((s) => s.id === statusId)!;
        const nextStatus = {
          ...updated,
          name: body.name ?? updated.name,
          category: body.category ?? updated.category,
          version: updated.version + 1,
        };
        boardState = {
          ...boardState,
          statuses: boardState.statuses.map((s) => (s.id === statusId ? nextStatus : s)),
        };
        return jsonResponse(nextStatus);
      }
      if (pathname === `/api/boards/${BOARD_ID}/labels` && method === 'POST') {
        const body = (await request?.json()) as { name: string; color: 'indigo' };
        if (body.name.toLowerCase() === 'bug') {
          return jsonResponse({ code: 'label.duplicate_name', status: 409 }, 409);
        }
        const created = {
          id: '01950000-0000-7000-8000-000000000599',
          name: body.name,
          color: body.color,
        };
        boardState = { ...boardState, labels: [...boardState.labels, created] };
        return jsonResponse(created, 201);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}/settings`]);

    expect(
      await screen.findByRole('heading', { name: 'Configurações do quadro' }),
    ).toBeInTheDocument();

    // No category selector exists in status creation or rows
    expect(screen.queryByLabelText('Categoria')).not.toBeInTheDocument();
    expect(screen.queryByText('Categoria')).not.toBeInTheDocument();

    // Add a new status with name only -> sends category IN_PROGRESS
    await user.type(screen.getByLabelText('Nome do status'), 'Revisão');
    await user.click(screen.getByRole('button', { name: 'Adicionar status' }));
    const renameInput = await screen.findByLabelText('Nome do status Revisão');
    expect(createdStatusPayloads).toEqual([
      { name: 'Revisão', category: 'IN_PROGRESS', countsAsDelivery: true },
    ]);
    await user.clear(renameInput);
    await user.type(renameInput, 'QA{Enter}');
    expect(await screen.findByLabelText('Nome do status QA')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mover QA para cima' }));
    await waitFor(() => {
      expect(boardState.statuses[2]?.name).toBe('QA');
    });

    // Deleting non-empty status shows status.not_empty error in dialog
    await user.click(screen.getByRole('button', { name: 'Excluir A fazer' }));
    const confirmDelete = await screen.findByRole('button', { name: 'Excluir' });
    await user.click(confirmDelete);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Mova as tarefas deste status antes de excluí-lo.',
    );
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    // Duplicate label shows label.duplicate_name error
    await user.type(screen.getByLabelText('Nome da etiqueta'), 'Bug');
    await user.click(screen.getByRole('button', { name: 'Adicionar etiqueta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Já existe uma etiqueta com esse nome.',
    );

    // Valid label succeeds
    await user.clear(screen.getByLabelText('Nome da etiqueta'));
    await user.type(screen.getByLabelText('Nome da etiqueta'), 'Frontend');
    await user.click(screen.getByRole('button', { name: 'Adicionar etiqueta' }));
    expect(await screen.findByText('Frontend')).toBeInTheDocument();
  });

  it('toggles status Done state immediately without losing or saving an unsaved name draft', async () => {
    const user = userEvent.setup();
    let boardState: Board = {
      ...BASE_BOARD,
      statuses: [...BASE_BOARD.statuses],
      labels: [...BASE_BOARD.labels],
    };
    const patchCalls: Array<{
      statusId: string;
      body: {
        name?: string;
        category?: 'TODO' | 'IN_PROGRESS' | 'DONE';
        version: number;
      };
    }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(OWNER_USER);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}` && method === 'GET') {
        return jsonResponse(boardState);
      }
      if (pathname.startsWith('/api/statuses/') && method === 'PATCH') {
        const statusId = pathname.split('/').pop()!;
        const body = (await request?.json()) as {
          name?: string;
          category?: 'TODO' | 'IN_PROGRESS' | 'DONE';
          version: number;
        };
        patchCalls.push({ statusId, body });
        const current = boardState.statuses.find((s) => s.id === statusId)!;
        const nextStatus = {
          ...current,
          name: body.name ?? current.name,
          category: body.category ?? current.category,
          version: current.version + 1,
        };
        boardState = {
          ...boardState,
          statuses: boardState.statuses.map((s) => (s.id === statusId ? nextStatus : s)),
        };
        return jsonResponse(nextStatus);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}/settings`]);

    const doingInput = (await screen.findByLabelText(
      'Nome do status Em andamento',
    )) as HTMLInputElement;
    const doingToggle = screen.getByRole('button', {
      name: 'Finalizado: Em andamento',
    });
    expect(doingToggle).toHaveAttribute('aria-pressed', 'false');

    // Type an unsaved draft in the input, then toggle Done ON
    await user.clear(doingInput);
    await user.type(doingInput, 'Em revisão local');
    await user.click(doingToggle);

    await waitFor(() => {
      expect(patchCalls).toHaveLength(1);
      expect(patchCalls[0]).toEqual({
        statusId: STATUS_DOING.id,
        body: { name: 'Em andamento', category: 'DONE', version: 0 },
      });
      expect(doingToggle).toHaveAttribute('aria-pressed', 'true');
    });
    // Unsaved draft stays intact in the input
    expect(doingInput.value).toBe('Em revisão local');

    // Toggle Done OFF -> sends saved name, IN_PROGRESS, and bumped version 1
    await user.click(doingToggle);

    await waitFor(() => {
      expect(patchCalls).toHaveLength(2);
      expect(patchCalls[1]).toEqual({
        statusId: STATUS_DOING.id,
        body: { name: 'Em andamento', category: 'IN_PROGRESS', version: 1 },
      });
      expect(doingToggle).toHaveAttribute('aria-pressed', 'false');
    });
    expect(doingInput.value).toBe('Em revisão local');
  });

  it('shows countsAsDelivery toggle only on DONE statuses, saves immediately, and opens ConflictDialog on 409', async () => {
    const user = userEvent.setup();
    let boardState: Board = {
      ...BASE_BOARD,
      statuses: [...BASE_BOARD.statuses],
    };
    const patchCalls: Array<{
      statusId: string;
      body: {
        name?: string;
        category?: 'TODO' | 'IN_PROGRESS' | 'DONE';
        countsAsDelivery?: boolean;
        version: number;
      };
    }> = [];
    let failNextWithConflict = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(OWNER_USER);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}` && method === 'GET') {
        return jsonResponse(boardState);
      }
      if (pathname.startsWith('/api/statuses/') && method === 'PATCH') {
        const statusId = pathname.split('/').pop()!;
        const body = (await request?.json()) as {
          name?: string;
          category?: 'TODO' | 'IN_PROGRESS' | 'DONE';
          countsAsDelivery?: boolean;
          version: number;
        };
        patchCalls.push({ statusId, body });
        if (failNextWithConflict) {
          failNextWithConflict = false;
          return jsonResponse({ code: 'resource.version_conflict', status: 409 }, 409);
        }
        const current = boardState.statuses.find((s) => s.id === statusId)!;
        const nextStatus = {
          ...current,
          name: body.name ?? current.name,
          category: body.category ?? current.category,
          countsAsDelivery: body.countsAsDelivery ?? current.countsAsDelivery,
          version: current.version + 1,
        };
        boardState = {
          ...boardState,
          statuses: boardState.statuses.map((s) => (s.id === statusId ? nextStatus : s)),
        };
        return jsonResponse(nextStatus);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}/settings`]);

    // Help text explains "Conta como entrega"
    expect(
      await screen.findByText(/Em Cancelado, desmarque Conta como entrega\./),
    ).toBeInTheDocument();

    // Non-DONE statuses do NOT show "Conta como entrega"
    expect(
      screen.queryByRole('button', { name: 'Conta como entrega: A fazer' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Conta como entrega: Em andamento' }),
    ).not.toBeInTheDocument();

    // DONE status shows "Conta como entrega" pressed=true
    const deliveryToggle = screen.getByRole('button', {
      name: 'Conta como entrega: Concluído',
    });
    expect(deliveryToggle).toHaveAttribute('aria-pressed', 'true');

    // Clicking saves immediately with countsAsDelivery: false
    await user.click(deliveryToggle);
    await waitFor(() => {
      expect(patchCalls).toHaveLength(1);
      expect(patchCalls[0]).toEqual({
        statusId: STATUS_DONE.id,
        body: {
          name: 'Concluído',
          category: 'DONE',
          countsAsDelivery: false,
          version: 0,
        },
      });
      expect(deliveryToggle).toHaveAttribute('aria-pressed', 'false');
    });

    // 409 on toggle opens ConflictDialog with attempted value
    failNextWithConflict = true;
    await user.click(deliveryToggle);
    expect(await screen.findByText('Conflito de edição')).toBeInTheDocument();
    expect(screen.getByText('Concluído: Conta como entrega')).toBeInTheDocument();
  });

  it('collapses and expands kanban columns, preserves composer draft, manages focus, and persists per board', async () => {
    const user = userEvent.setup();
    const OTHER_BOARD_ID = '01950000-0000-7000-8000-000000000302';
    const OTHER_BOARD: Board = {
      ...BASE_BOARD,
      id: OTHER_BOARD_ID,
      name: 'Outro quadro',
    };

    const queryClient = createAppQueryClient();
    const view = render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter>
          <KanbanView
            key={BOARD_ID}
            boardId={BOARD_ID}
            statuses={[STATUS_TODO, STATUS_DOING, STATUS_DONE]}
            tasks={[TASK_1_SUMMARY, TASK_2_SUMMARY]}
            moveError={null}
            isCreatingTask={false}
            onDismissMoveError={() => {}}
            onSelectTask={() => {}}
            onMoveTask={() => {}}
            onQuickCreate={() => {}}
          />
        </MemoryRouter>
      </AppProviders>,
    );

    const todoColumn = screen.getByRole('region', { name: 'Coluna A fazer' });
    expect(within(todoColumn).getByText('Configurar proxy reverso')).toBeInTheDocument();

    // Open composer and type a draft before collapsing
    await user.click(
      within(todoColumn).getByRole('button', { name: 'Adicionar tarefa' }),
    );
    await user.type(
      within(todoColumn).getByLabelText('Título da nova tarefa em A fazer'),
      'Rascunho preservado',
    );

    // Collapse "A fazer" -> hides cards & composer, shows name + count, moves focus to expand button
    const collapseButton = within(todoColumn).getByRole('button', {
      name: 'Recolher coluna A fazer',
    });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
    await user.click(collapseButton);

    const collapsedTodoColumn = screen.getByRole('region', { name: 'Coluna A fazer' });
    expect(
      within(collapsedTodoColumn).queryByText('Configurar proxy reverso'),
    ).not.toBeInTheDocument();
    expect(
      within(collapsedTodoColumn).queryByRole('button', { name: 'Adicionar tarefa' }),
    ).not.toBeInTheDocument();
    expect(within(collapsedTodoColumn).getByText('A fazer')).toBeInTheDocument();

    const expandButton = within(collapsedTodoColumn).getByRole('button', {
      name: 'Expandir coluna A fazer, 1 tarefa',
    });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    expect(expandButton).toHaveFocus();

    // Persisted in localStorage for this board
    expect(localStorage.getItem(`opendashboard:collapsed-columns:${BOARD_ID}`)).toBe(
      JSON.stringify([STATUS_TODO.id]),
    );

    // Expand again -> restores cards, composer draft, and focuses collapse button
    await user.click(expandButton);
    const expandedTodoColumn = screen.getByRole('region', { name: 'Coluna A fazer' });
    expect(
      within(expandedTodoColumn).getByText('Configurar proxy reverso'),
    ).toBeInTheDocument();
    expect(
      (
        within(expandedTodoColumn).getByLabelText(
          'Título da nova tarefa em A fazer',
        ) as HTMLInputElement
      ).value,
    ).toBe('Rascunho preservado');
    const restoredCollapseButton = within(expandedTodoColumn).getByRole('button', {
      name: 'Recolher coluna A fazer',
    });
    expect(restoredCollapseButton).toHaveFocus();
    expect(
      localStorage.getItem(`opendashboard:collapsed-columns:${BOARD_ID}`),
    ).toBeNull();

    // Collapse again and remount -> state persists, focus is NOT stolen on initial mount
    await user.click(restoredCollapseButton);
    view.unmount();

    const remountView = render(
      <AppProviders queryClient={createAppQueryClient()}>
        <MemoryRouter>
          <KanbanView
            key={BOARD_ID}
            boardId={BOARD_ID}
            statuses={[STATUS_TODO, STATUS_DOING, STATUS_DONE]}
            tasks={[TASK_1_SUMMARY, TASK_2_SUMMARY]}
            moveError={null}
            isCreatingTask={false}
            onDismissMoveError={() => {}}
            onSelectTask={() => {}}
            onMoveTask={() => {}}
            onQuickCreate={() => {}}
          />
        </MemoryRouter>
      </AppProviders>,
    );

    const persistedExpandButton = screen.getByRole('button', {
      name: 'Expandir coluna A fazer, 1 tarefa',
    });
    expect(persistedExpandButton).toBeInTheDocument();
    expect(persistedExpandButton).not.toHaveFocus();
    expect(screen.queryByText('Configurar proxy reverso')).not.toBeInTheDocument();

    // Rendering a different board is unaffected by BOARD_ID's collapsed state
    remountView.rerender(
      <AppProviders queryClient={createAppQueryClient()}>
        <MemoryRouter>
          <KanbanView
            key={OTHER_BOARD.id}
            boardId={OTHER_BOARD.id}
            statuses={OTHER_BOARD.statuses}
            tasks={[TASK_1_SUMMARY, TASK_2_SUMMARY]}
            moveError={null}
            isCreatingTask={false}
            onDismissMoveError={() => {}}
            onSelectTask={() => {}}
            onMoveTask={() => {}}
            onQuickCreate={() => {}}
          />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(screen.getByText('Configurar proxy reverso')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Recolher coluna A fazer' }),
    ).toBeInTheDocument();
  });

  it('supports client-side "Minhas tarefas" without disabling drag, collapses >14d DONE tasks, and hides MEDIUM priority only on kanban cards', async () => {
    const user = userEvent.setup();
    const oldUpdatedAt = new Date(Date.now() - 20 * 86_400_000).toISOString();
    const recentUpdatedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();

    const TASK_MEDIUM_OTHER: TaskSummary = {
      ...TASK_2_SUMMARY,
      id: '01950000-0000-7000-8000-000000000605',
      number: 5,
      title: 'Tarefa média de outra pessoa',
      statusId: STATUS_DOING.id,
      priority: 'MEDIUM',
      assignee: { id: 'other-user', name: 'Outro', avatarUrl: null },
      updatedAt: recentUpdatedAt,
    };

    const TASK_OLD_DONE_1: TaskSummary = {
      ...TASK_2_SUMMARY,
      id: '01950000-0000-7000-8000-000000000606',
      number: 6,
      title: 'Entrega antiga 1',
      statusId: STATUS_DONE.id,
      priority: 'MEDIUM',
      assignee: { id: OWNER_USER.id, name: OWNER_USER.name, avatarUrl: null },
      updatedAt: oldUpdatedAt,
    };

    const TASK_OLD_DONE_2: TaskSummary = {
      ...TASK_2_SUMMARY,
      id: '01950000-0000-7000-8000-000000000607',
      number: 7,
      title: 'Entrega antiga 2',
      statusId: STATUS_DONE.id,
      priority: 'LOW',
      assignee: null,
      updatedAt: oldUpdatedAt,
    };

    const allTasks = [
      TASK_1_SUMMARY,
      TASK_MEDIUM_OTHER,
      TASK_OLD_DONE_1,
      TASK_OLD_DONE_2,
    ];
    let serverTasksCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, searchParams, method } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(OWNER_USER);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'GET') {
        serverTasksCalls += 1;
        // "Minhas tarefas" must NEVER send assignee query param to the server
        expect(searchParams.get('assignee')).toBeNull();
        return jsonResponse(allTasks);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}`]);

    expect(
      await screen.findByRole('button', { name: 'Configurar proxy reverso' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Tarefa média de outra pessoa' }),
    ).toBeInTheDocument();

    // Kanban cards hide MEDIUM priority badge, while keeping HIGH
    expect(screen.getByText('Alta')).toBeInTheDocument();
    expect(screen.queryByText('Média')).not.toBeInTheDocument();

    // DONE column has ONLY old tasks (>14d): shows "Exibir 2 finalizadas há mais de 14 dias", NOT "Sem tarefas", and header counts all (2)
    const doneColumn = screen.getByRole('region', { name: 'Coluna Concluído' });
    expect(within(doneColumn).getByText('2')).toBeInTheDocument();
    expect(within(doneColumn).queryByText('Entrega antiga 1')).not.toBeInTheDocument();
    expect(within(doneColumn).queryByText('Sem tarefas')).not.toBeInTheDocument();

    const showOldBtn = within(doneColumn).getByRole('button', {
      name: 'Exibir 2 finalizadas há mais de 14 dias',
    });
    await user.click(showOldBtn);
    expect(within(doneColumn).getByText('Entrega antiga 1')).toBeInTheDocument();
    expect(within(doneColumn).getByText('Entrega antiga 2')).toBeInTheDocument();

    await user.click(
      within(doneColumn).getByRole('button', {
        name: 'Ocultar finalizadas há mais de 14 dias',
      }),
    );
    expect(within(doneColumn).queryByText('Entrega antiga 1')).not.toBeInTheDocument();

    // Toggle "Minhas tarefas": filters client-side (no extra server call), drag stays enabled (no filteredDragHint)
    const callsBeforeMine = serverTasksCalls;
    const onlyMineBtn = screen.getByRole('button', { name: 'Minhas tarefas' });
    expect(onlyMineBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(onlyMineBtn);

    expect(onlyMineBtn).toHaveAttribute('aria-pressed', 'true');
    expect(serverTasksCalls).toBe(callsBeforeMine);
    expect(
      screen.queryByRole('button', { name: 'Tarefa média de outra pessoa' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Configurar proxy reverso' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Limpe os filtros para reordenar as tarefas.'),
    ).not.toBeInTheDocument();

    // In List view, old DONE tasks are shown and MEDIUM priority stays visible
    await user.click(onlyMineBtn);
    await user.click(screen.getByRole('button', { name: 'Lista' }));
    expect(await screen.findByText('Entrega antiga 1')).toBeInTheDocument();
    expect(screen.getAllByText('Média').length).toBeGreaterThan(0);
  });

  it('pre-selects current user when creating tasks with "Minhas tarefas" active and combines cleanly with "Atribuídas a mim"', async () => {
    const user = userEvent.setup();
    const createdPayloads: Array<{ title: string; assigneeId?: string | null }> = [];
    const members = [
      {
        userId: OWNER_USER.id,
        name: OWNER_USER.name,
        email: OWNER_USER.email,
        avatarUrl: null,
        role: 'OWNER' as const,
        joinedAt: '2026-12-01T12:00:00Z',
      },
      {
        userId: 'other-user',
        name: 'Outro Membro',
        email: 'outro@opendashboard.dev',
        avatarUrl: null,
        role: 'MEMBER' as const,
        joinedAt: '2026-12-02T12:00:00Z',
      },
    ];
    let boardTasks: TaskSummary[] = [
      TASK_1_SUMMARY,
      {
        ...TASK_2_SUMMARY,
        id: '01950000-0000-7000-8000-000000000608',
        number: 8,
        title: 'Tarefa de outro',
        assignee: { id: 'other-user', name: 'Outro Membro', avatarUrl: null },
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, searchParams, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(OWNER_USER);
      if (pathname === '/api/teams') return jsonResponse([TEAM_OWNER]);
      if (pathname === `/api/teams/${TEAM_ID}`) return jsonResponse(TEAM_OWNER);
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse(members);
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'GET') {
        if (searchParams.get('assignee') === 'me') {
          return jsonResponse(
            boardTasks.filter((task) => task.assignee?.id === OWNER_USER.id),
          );
        }
        return jsonResponse(boardTasks);
      }
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'POST') {
        const body = (await request?.json()) as {
          title: string;
          statusId?: string;
          assigneeId?: string | null;
        };
        createdPayloads.push({ title: body.title, assigneeId: body.assigneeId });
        const createdTask: Task = {
          ...TASK_1_SUMMARY,
          id: `01950000-0000-7000-8000-00000000070${createdPayloads.length}`,
          boardId: BOARD_ID,
          number: 20 + createdPayloads.length,
          title: body.title,
          description: null,
          statusId: body.statusId ?? STATUS_TODO.id,
          assignee:
            body.assigneeId === OWNER_USER.id
              ? { id: OWNER_USER.id, name: OWNER_USER.name, avatarUrl: null }
              : null,
          parent: null,
          creator: { id: OWNER_USER.id, name: OWNER_USER.name, avatarUrl: null },
          timeSpentMinutes: 0,
        };
        boardTasks = [...boardTasks, createdTask];
        return jsonResponse(createdTask, 201);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?mine=1`]);

    expect(
      await screen.findByRole('button', { name: 'Configurar proxy reverso' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Tarefa de outro' }),
    ).not.toBeInTheDocument();

    // "Nova tarefa" dialog pre-selects current user (Ada Lovelace) as assignee
    await user.click(screen.getByRole('button', { name: 'Nova tarefa' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Responsável')).toHaveTextContent(
      OWNER_USER.name,
    );
    await user.type(within(dialog).getByLabelText('Título'), 'Minha tarefa pelo modal');
    await user.click(within(dialog).getByRole('button', { name: 'Criar tarefa' }));

    await waitFor(() => {
      expect(createdPayloads[0]).toEqual({
        title: 'Minha tarefa pelo modal',
        assigneeId: OWNER_USER.id,
      });
    });

    // Quick-create ("Adicionar tarefa") in a column also assigns to current user
    const todoColumn = screen.getByRole('region', { name: 'Coluna A fazer' });
    await user.click(
      within(todoColumn).getByRole('button', { name: 'Adicionar tarefa' }),
    );
    await user.type(
      within(todoColumn).getByLabelText('Título da nova tarefa em A fazer'),
      'Minha tarefa rápida{Enter}',
    );
    await waitFor(() => {
      expect(createdPayloads[1]).toEqual({
        title: 'Minha tarefa rápida',
        assigneeId: OWNER_USER.id,
      });
    });

    // Combining "Atribuídas a mim" (server filter) + "Minhas tarefas" (?mine=1) works without breaking
    // jsdom doesn't implement scrollIntoView, which Radix Select calls on open
    Element.prototype.scrollIntoView ??= () => {};
    screen.getByLabelText('Responsável').focus();
    await user.keyboard('{Enter}');
    (await screen.findByRole('option', { name: 'Atribuídas a mim' })).focus();
    await user.keyboard('{Enter}');
    expect(
      await screen.findByRole('button', { name: 'Configurar proxy reverso' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Tarefa de outro' }),
    ).not.toBeInTheDocument();

    // Clear filters clears both server filter and "Minhas tarefas"
    await user.click(screen.getAllByRole('button', { name: 'Limpar filtros' })[0]!);
    expect(
      await screen.findByRole('button', { name: 'Tarefa de outro' }),
    ).toBeInTheDocument();
  });
});
