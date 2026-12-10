import { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import type { Task, TaskSummary } from '@/features/tasks/api/tasksApi';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import { ConflictDialog } from '@/shared/ui/conflict-dialog';
import type { Board } from './api/boardsApi';
import { useBoardEvents } from './hooks/useBoardEvents';

type EventListenerFn = (event: MessageEvent<string>) => void;

class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readonly url: string;
  closed = false;
  onerror: ((event: Event) => void) | null = null;
  private listeners = new Map<string, Set<EventListenerFn>>();

  constructor(url: string | URL) {
    this.url = String(url);
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    if (typeof listener !== 'function') {
      return;
    }
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener as EventListenerFn);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    if (typeof listener !== 'function') {
      return;
    }
    this.listeners.get(type)?.delete(listener as EventListenerFn);
  }

  close() {
    this.closed = true;
  }

  emit(type: string, payload?: unknown) {
    const data = payload === undefined ? '' : JSON.stringify(payload);
    const event = new MessageEvent(type, { data });
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  triggerError() {
    this.onerror?.(new Event('error'));
  }
}

const USER_ANA = {
  id: '01950000-0000-7000-8000-000000000001',
  email: 'ana@opendashboard.dev',
  name: 'Ana Silva',
  avatarUrl: null,
  locale: 'pt-BR',
};

const USER_BRUNO = {
  id: '01950000-0000-7000-8000-000000000002',
  email: 'bruno@opendashboard.dev',
  name: 'Bruno Costa',
  avatarUrl: null,
  locale: 'pt-BR',
};

const TEAM_ID = '01950000-0000-7000-8000-000000000101';
const BOARD_ID = '01950000-0000-7000-8000-000000000301';
const TASK_ID = '01950000-0000-7000-8000-000000000630';

const STATUS_TODO = {
  id: '01950000-0000-7000-8000-000000000401',
  name: 'A fazer',
  category: 'TODO' as const,
  countsAsDelivery: true,
  position: 'a0',
  version: 1,
};

const STATUS_DONE = {
  id: '01950000-0000-7000-8000-000000000403',
  name: 'Concluído',
  category: 'DONE' as const,
  countsAsDelivery: true,
  position: 'a1',
  version: 0,
};

const BASE_BOARD: Board = {
  id: BOARD_ID,
  teamId: TEAM_ID,
  name: 'Sprint 5',
  description: 'Tempo real',
  statuses: [STATUS_TODO, STATUS_DONE],
  labels: [],
  version: 1,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
};

const BASE_TASK_SUMMARY: TaskSummary = {
  id: TASK_ID,
  number: 30,
  title: 'Título original',
  statusId: STATUS_TODO.id,
  position: 'a0',
  priority: 'MEDIUM',
  assignee: null,
  dueDate: null,
  labels: [],
  parentId: null,
  parentNumber: null,
  subtaskCount: 0,
  subtaskDoneCount: 0,
  commentCount: 0,
  attachmentCount: 0,
  creatorId: USER_ANA.id,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-04T11:00:00Z',
  version: 1,
};

const BASE_TASK_DETAIL: Task = {
  ...BASE_TASK_SUMMARY,
  boardId: BOARD_ID,
  description: null,
  parent: null,
  creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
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
    method: input instanceof Request ? input.method : (init?.method ?? 'GET'),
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

describe('Phase 5: realtime SSE events and ConflictDialog concurrency', () => {
  const originalEventSource = globalThis.EventSource;

  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=phase5-csrf-token; path=/';
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalEventSource) {
      vi.stubGlobal('EventSource', originalEventSource);
    } else {
      vi.unstubAllGlobals();
    }
  });

  it('connects to SSE, shows Live badge, batches task invalidations, and redirects on board.deleted', async () => {
    let tasks: TaskSummary[] = [BASE_TASK_SUMMARY];
    let taskFetchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname } = getRequestInfo(input, init);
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
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/home`) {
        return jsonResponse({
          myTasks: { count: 0, tasks: [] },
          boards: [],
          activity: [],
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse({
          from: '2026-12-07',
          to: '2026-12-10',
          scope: 'TEAM',
          attention: {
            staleDays: 7,
            taskCount: 0,
            stale: { count: 0, tasks: [] },
            overdue: { count: 0, tasks: [] },
            unassigned: { count: 0, tasks: [] },
          },
          deliveries: { created: 0, delivered: 0, reopened: 0, openNow: 0, weeks: [] },
          cycle: { measuredCount: 0, medianHours: null, p85Hours: null, statuses: [] },
          workload: [],
        });
      }
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        taskFetchCount += 1;
        return jsonResponse(tasks);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}`]);

    expect(
      await screen.findByRole('button', { name: 'Título original' }),
    ).toBeInTheDocument();

    // EventSource opened for board events
    expect(FakeEventSource.instances).toHaveLength(1);
    const source = FakeEventSource.instances[0]!;
    expect(source.url).toContain(`/api/boards/${BOARD_ID}/events`);

    // Ready -> displays Live indicator and triggers initial tasks resync
    act(() => {
      source.emit('ready');
    });
    expect(await screen.findByText('Ao vivo')).toBeInTheDocument();
    await waitFor(() => {
      expect(taskFetchCount).toBe(2);
    });

    // Burst of two task events within 300ms -> batched into ONE refetch
    const beforeBurstFetches = taskFetchCount;
    tasks = [
      BASE_TASK_SUMMARY,
      {
        ...BASE_TASK_SUMMARY,
        id: '01950000-0000-7000-8000-000000000631',
        number: 31,
        title: 'Criada por outro usuário',
      },
    ];
    act(() => {
      source.emit('task.created', {
        taskId: '01950000-0000-7000-8000-000000000631',
        actorId: USER_BRUNO.id,
      });
      source.emit('task.updated', {
        taskId: TASK_ID,
        actorId: USER_BRUNO.id,
        version: 2,
      });
    });

    expect(
      await screen.findByRole('button', { name: 'Criada por outro usuário' }),
    ).toBeInTheDocument();
    expect(taskFetchCount - beforeBurstFetches).toBe(1);

    // board.deleted -> closes EventSource and redirects to team home with translated notice
    act(() => {
      source.emit('board.deleted', { boardId: BOARD_ID, actorId: USER_BRUNO.id });
    });

    expect(source.closed).toBe(true);
    expect(
      await screen.findByText('Este quadro foi excluído por outro membro da equipe.'),
    ).toBeInTheDocument();

    // Switching language updates the notice dynamically (key stored in router state, not translated text)
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(
      await screen.findByText('This board was deleted by another team member.'),
    ).toBeInTheDocument();

    // Dismissing clears the notice and removes router state
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Dismiss alert' }));
    expect(
      screen.queryByText('This board was deleted by another team member.'),
    ).not.toBeInTheDocument();
  });

  it('pauses SSE invalidations while dragging and flushes them as soon as drag ends', async () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    function DragHarness() {
      const [dragging, setDragging] = useState(true);
      const status = useBoardEvents({
        boardId: BOARD_ID,
        teamId: TEAM_ID,
        isDragging: dragging,
        batchDelayMs: 20,
      });
      return (
        <div>
          <span>{status}</span>
          <button type="button" onClick={() => setDragging(false)}>
            End drag
          </button>
        </div>
      );
    }

    const user = userEvent.setup();
    render(
      <AppProviders queryClient={queryClient}>
        <DragHarness />
      </AppProviders>,
    );

    const source = FakeEventSource.instances[0]!;
    act(() => {
      source.emit('ready');
      source.emit('task.moved', {
        taskId: TASK_ID,
        actorId: USER_BRUNO.id,
        version: 2,
      });
    });

    // Wait longer than batchDelayMs: while dragging, nothing is invalidated
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(invalidateSpy).not.toHaveBeenCalled();

    // End drag -> queued invalidations flush immediately
    await user.click(screen.getByRole('button', { name: 'End drag' }));
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['boards', BOARD_ID, 'tasks'] }),
      );
    });
  });

  it('reconnects with backoff and full resync on ready, and stops permanently on 404 probe', async () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const onUnavailable = vi.fn();
    let probeStatus = 200;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return jsonResponse(
        probeStatus === 404 ? { code: 'resource.not_found', status: 404 } : BASE_BOARD,
        probeStatus,
      );
    });

    function ReconnectHarness() {
      const status = useBoardEvents({
        boardId: BOARD_ID,
        teamId: TEAM_ID,
        activeTaskId: TASK_ID,
        batchDelayMs: 10,
        initialReconnectDelayMs: 20,
        maxReconnectDelayMs: 100,
        onBoardUnavailable: onUnavailable,
      });
      return <span>{status}</span>;
    }

    render(
      <AppProviders queryClient={queryClient}>
        <ReconnectHarness />
      </AppProviders>,
    );

    const first = FakeEventSource.instances[0]!;
    act(() => {
      first.emit('ready');
    });
    expect(await screen.findByText('live')).toBeInTheDocument();

    // Drop connection -> shows reconnecting, probes (200), opens 2nd EventSource
    act(() => {
      first.triggerError();
    });
    expect(await screen.findByText('reconnecting')).toBeInTheDocument();
    expect(first.closed).toBe(true);

    await waitFor(() => {
      expect(FakeEventSource.instances).toHaveLength(2);
    });

    // Second source receives ready after drop -> triggers full board + active task + sub-resources resync
    const second = FakeEventSource.instances[1]!;
    act(() => {
      second.emit('ready');
    });
    expect(await screen.findByText('live')).toBeInTheDocument();
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['boards', BOARD_ID] }),
      );
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['tasks', TASK_ID], exact: true }),
      );
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['tasks', TASK_ID, 'subtasks'] }),
      );
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['tasks', TASK_ID, 'comments'] }),
      );
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['tasks', TASK_ID, 'attachments'] }),
      );
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['tasks', TASK_ID, 'history'] }),
      );
    });

    // Drop again with 404 probe (e.g. removed from team) -> closes permanently without 3rd EventSource
    probeStatus = 404;
    act(() => {
      second.triggerError();
    });
    await waitFor(() => {
      expect(onUnavailable).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText('closed')).toBeInTheDocument();
    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('preserves unsaved title draft while updating priority via SSE, shows banner, and triggers ConflictDialog on stale save', async () => {
    const user = userEvent.setup();
    let currentTask: Task = { ...BASE_TASK_DETAIL };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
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
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/home`) {
        return jsonResponse({
          myTasks: { count: 0, tasks: [] },
          boards: [],
          activity: [],
        });
      }
      if (pathname === `/api/teams/${TEAM_ID}/reports/progress`) {
        return jsonResponse({
          from: '2026-12-07',
          to: '2026-12-10',
          scope: 'TEAM',
          attention: {
            staleDays: 7,
            taskCount: 0,
            stale: { count: 0, tasks: [] },
            overdue: { count: 0, tasks: [] },
            unassigned: { count: 0, tasks: [] },
          },
          deliveries: { created: 0, delivered: 0, reopened: 0, openNow: 0, weeks: [] },
          cycle: { measuredCount: 0, medianHours: null, p85Hours: null, statuses: [] },
          workload: [],
        });
      }
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([currentTask]);
      }
      if (pathname === `/api/tasks/${TASK_ID}` && method === 'GET') {
        return jsonResponse(currentTask);
      }
      if (pathname === `/api/tasks/${TASK_ID}` && method === 'PATCH') {
        const body = (await request?.json()) as { title?: string; version: number };
        // Must send original draft baseVersion (1), NOT SSE-refetched version (2)!
        expect(body.version).toBe(1);
        return jsonResponse({ code: 'task.version_conflict', status: 409 }, 409);
      }
      if (pathname.endsWith('/time-entries')) {
        return jsonResponse({
          entries: [],
          ownMinutes: 0,
          subtaskMinutes: 0,
          totalMinutes: 0,
        });
      }
      if (
        pathname.endsWith('/subtasks') ||
        pathname.endsWith('/attachments') ||
        pathname.endsWith('/comments') ||
        pathname.endsWith('/hooks') ||
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`]);

    const titleInput = (await screen.findByLabelText('Título')) as HTMLInputElement;
    expect(titleInput.value).toBe('Título original');

    const source = FakeEventSource.instances[0]!;
    act(() => {
      source.emit('ready');
    });

    // User B starts editing title without blurring
    await user.clear(titleInput);
    await user.type(titleInput, 'Rascunho de B');

    // User A updates title & priority on server and SSE notifies User B
    currentTask = {
      ...currentTask,
      title: 'Título salvo por A',
      priority: 'URGENT',
      version: 2,
    };
    act(() => {
      source.emit('task.updated', {
        taskId: TASK_ID,
        actorId: USER_BRUNO.id,
        version: 2,
      });
    });

    // B sees external update banner, priority updated to Urgente, AND keeps their title draft!
    expect(
      await screen.findByText('Tarefa alterada por outra pessoa.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Prioridade')).toHaveTextContent('Urgente');
    expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe(
      'Rascunho de B',
    );

    // B blurs title -> sends baseVersion 1 -> server replies 409 -> ConflictDialog appears with B's text
    await user.tab();
    const conflictTitle = await screen.findByText('Conflito de edição');
    const conflictDialog = conflictTitle.closest('[role="dialog"]') as HTMLElement;
    expect(within(conflictDialog).getByText('Rascunho de B')).toBeInTheDocument();
    expect(
      within(conflictDialog).getByRole('button', { name: 'Copiar' }),
    ).toBeInTheDocument();

    // B clicks Reload -> sees A's saved title and banner disappears
    await user.click(within(conflictDialog).getByRole('button', { name: 'Recarregar' }));
    await waitFor(() => {
      expect((screen.getByLabelText('Título') as HTMLInputElement).value).toBe(
        'Título salvo por A',
      );
    });
    expect(
      screen.queryByText('Tarefa alterada por outra pessoa.'),
    ).not.toBeInTheDocument();
  });

  it('shows ConflictDialog on board and status 409 version_conflict in BoardSettingsPage', async () => {
    const user = userEvent.setup();
    let boardState: Board = {
      ...BASE_BOARD,
      statuses: [...BASE_BOARD.statuses],
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method } = getRequestInfo(input, init);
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
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}` && method === 'GET') {
        return jsonResponse(boardState);
      }
      if (pathname === `/api/boards/${BOARD_ID}` && method === 'PATCH') {
        boardState = { ...boardState, name: 'Sprint 5 (remoto)', version: 2 };
        return jsonResponse({ code: 'board.version_conflict', status: 409 }, 409);
      }
      if (pathname === `/api/statuses/${STATUS_TODO.id}` && method === 'PATCH') {
        boardState = {
          ...boardState,
          statuses: [{ ...STATUS_TODO, name: 'Backlog remoto', version: 2 }, STATUS_DONE],
        };
        return jsonResponse({ code: 'status.version_conflict', status: 409 }, 409);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}/settings`]);

    // Board 409 -> ConflictDialog with attempted name -> Reload shows remote name
    const boardNameInput = (await screen.findByLabelText('Nome')) as HTMLInputElement;
    await user.clear(boardNameInput);
    await user.type(boardNameInput, 'Sprint 5 (meu rascunho)');
    await user.click(screen.getAllByRole('button', { name: 'Salvar' })[0]!);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Conflito de edição')).toBeInTheDocument();
    expect(within(dialog).getByText(/Sprint 5 \(meu rascunho\)/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Recarregar' }));
    await waitFor(() => {
      expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe(
        'Sprint 5 (remoto)',
      );
    });

    // Status 409 -> ConflictDialog with attempted status -> Reload shows remote status name
    const statusInput = screen.getByLabelText(
      'Nome do status A fazer',
    ) as HTMLInputElement;
    await user.clear(statusInput);
    await user.type(statusInput, 'Meu status{Enter}');

    const statusDialog = await screen.findByRole('dialog');
    expect(within(statusDialog).getByText('Conflito de edição')).toBeInTheDocument();
    expect(within(statusDialog).getByText('Meu status')).toBeInTheDocument();

    await user.click(within(statusDialog).getByRole('button', { name: 'Recarregar' }));
    expect(
      await screen.findByLabelText('Nome do status Backlog remoto'),
    ).toBeInTheDocument();
  });

  it('resets realtime status to connecting immediately when boardId changes', async () => {
    const queryClient = createAppQueryClient();
    const OTHER_BOARD_ID = '01950000-0000-7000-8000-000000000302';

    function SwitchBoardHarness() {
      const [currentBoardId, setCurrentBoardId] = useState(BOARD_ID);
      const status = useBoardEvents({
        boardId: currentBoardId,
        teamId: TEAM_ID,
        batchDelayMs: 10,
      });
      return (
        <div>
          <span data-testid="rt-status">{status}</span>
          <button type="button" onClick={() => setCurrentBoardId(OTHER_BOARD_ID)}>
            Switch board
          </button>
        </div>
      );
    }

    const user = userEvent.setup();
    render(
      <AppProviders queryClient={queryClient}>
        <SwitchBoardHarness />
      </AppProviders>,
    );

    const first = FakeEventSource.instances[0]!;
    act(() => {
      first.emit('ready');
    });
    expect(screen.getByTestId('rt-status')).toHaveTextContent('live');

    // Switch board -> immediately resets to connecting until new stream emits ready
    await user.click(screen.getByRole('button', { name: 'Switch board' }));
    expect(screen.getByTestId('rt-status')).toHaveTextContent('connecting');
    expect(first.closed).toBe(true);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(FakeEventSource.instances[1]!.url).toContain(
      `/api/boards/${OTHER_BOARD_ID}/events`,
    );

    act(() => {
      FakeEventSource.instances[1]!.emit('ready');
    });
    expect(screen.getByTestId('rt-status')).toHaveTextContent('live');
  });

  it('shows manual-copy fallback notice instead of Copied when clipboard write fails', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockRejectedValue(new Error('Clipboard blocked'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <ConflictDialog
        open
        attemptedValue="Texto preservado"
        onCancel={vi.fn()}
        onReload={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Copiar' }));

    expect(writeText).toHaveBeenCalledWith('Texto preservado');
    expect(
      await screen.findByText('Não foi possível copiar. O texto está selecionado.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Copiado')).not.toBeInTheDocument();
  });

  it('invalidates parent task time and team reports when task.deleted arrives with parentId', async () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const PARENT_ID = '01950000-0000-7000-8000-000000000600';
    const SUBTASK_ID = '01950000-0000-7000-8000-000000000699';

    function Harness() {
      useBoardEvents({
        boardId: BOARD_ID,
        teamId: TEAM_ID,
        activeTaskId: PARENT_ID,
        batchDelayMs: 10,
      });
      return null;
    }

    render(
      <AppProviders queryClient={queryClient}>
        <Harness />
      </AppProviders>,
    );

    const source = FakeEventSource.instances[0]!;
    act(() => {
      source.emit('ready');
      source.emit('task.deleted', {
        taskId: SUBTASK_ID,
        parentId: PARENT_ID,
        actorId: USER_BRUNO.id,
      });
    });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['tasks', PARENT_ID, 'time-entries'] }),
      );
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: ['teams', TEAM_ID, 'reports'] }),
      );
    });
  });

  it('invalidates team reports in batch on task, comment, attachment, and board.updated events', async () => {
    const queryClient = createAppQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    function Harness() {
      useBoardEvents({
        boardId: BOARD_ID,
        teamId: TEAM_ID,
        batchDelayMs: 10,
      });
      return null;
    }

    render(
      <AppProviders queryClient={queryClient}>
        <Harness />
      </AppProviders>,
    );

    const source = FakeEventSource.instances[0]!;
    act(() => {
      source.emit('ready');
    });

    const cases: Array<[string, unknown]> = [
      ['task.created', { taskId: TASK_ID, parentId: null, actorId: USER_BRUNO.id }],
      ['task.moved', { taskId: TASK_ID, parentId: null, actorId: USER_BRUNO.id }],
      ['task.comments_changed', { taskId: TASK_ID, actorId: USER_BRUNO.id }],
      ['task.attachments_changed', { taskId: TASK_ID, actorId: USER_BRUNO.id }],
      ['board.updated', { boardId: BOARD_ID, actorId: USER_BRUNO.id }],
    ];

    for (const [eventType, payload] of cases) {
      invalidateSpy.mockClear();
      act(() => {
        source.emit(eventType, payload);
      });
      await waitFor(() => {
        expect(invalidateSpy).toHaveBeenCalledWith(
          expect.objectContaining({ queryKey: ['teams', TEAM_ID, 'reports'] }),
        );
      });
    }
  });
});
