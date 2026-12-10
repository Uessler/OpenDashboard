import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import type { Board } from '@/features/boards/api/boardsApi';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import { MAX_ATTACHMENT_SIZE_BYTES } from '@/shared/lib/formatFileSize';
import type {
  Attachment,
  Comment,
  HistoryEntry,
  Task,
  TaskSummary,
} from './api/tasksApi';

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

const BASE_BOARD: Board = {
  id: BOARD_ID,
  teamId: TEAM_ID,
  name: 'Sprint 3',
  description: null,
  statuses: [STATUS_TODO, STATUS_DOING, STATUS_DONE],
  labels: [],
  version: 0,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
};

const PARENT_TASK_ID = '01950000-0000-7000-8000-000000000610';
const SUBTASK_1_ID = '01950000-0000-7000-8000-000000000611';
const SUBTASK_2_ID = '01950000-0000-7000-8000-000000000612';

const PARENT_SUMMARY: TaskSummary = {
  id: PARENT_TASK_ID,
  number: 10,
  title: 'Entregar Fase 3',
  statusId: STATUS_DOING.id,
  position: 'a0',
  priority: 'HIGH',
  assignee: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  dueDate: null,
  labels: [],
  parentId: null,
  parentNumber: null,
  subtaskCount: 2,
  subtaskDoneCount: 1,
  commentCount: 2,
  attachmentCount: 1,
  creatorId: USER_ANA.id,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-04T11:00:00Z',
  version: 1,
};

const SUBTASK_1_SUMMARY: TaskSummary = {
  id: SUBTASK_1_ID,
  number: 11,
  title: 'Criar testes de anexos',
  statusId: STATUS_TODO.id,
  position: 'a0',
  priority: 'MEDIUM',
  assignee: { id: USER_BRUNO.id, name: USER_BRUNO.name, avatarUrl: null },
  dueDate: null,
  labels: [],
  parentId: PARENT_TASK_ID,
  parentNumber: 10,
  subtaskCount: 0,
  subtaskDoneCount: 0,
  commentCount: 0,
  attachmentCount: 0,
  creatorId: USER_ANA.id,
  createdAt: '2026-12-02T12:00:00Z',
  updatedAt: '2026-12-04T10:00:00Z',
  version: 0,
};

const SUBTASK_2_SUMMARY: TaskSummary = {
  id: SUBTASK_2_ID,
  number: 12,
  title: 'Definir chaves de i18n',
  statusId: STATUS_DONE.id,
  position: 'a0',
  priority: 'LOW',
  assignee: null,
  dueDate: null,
  labels: [],
  parentId: PARENT_TASK_ID,
  parentNumber: 10,
  subtaskCount: 0,
  subtaskDoneCount: 0,
  commentCount: 0,
  attachmentCount: 0,
  creatorId: USER_ANA.id,
  createdAt: '2026-12-02T13:00:00Z',
  updatedAt: '2026-12-04T10:30:00Z',
  version: 0,
};

const PARENT_DETAIL: Task = {
  ...PARENT_SUMMARY,
  boardId: BOARD_ID,
  description: 'Implementar subtarefas, anexos, comentários e histórico.',
  parent: null,
  creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  timeSpentMinutes: 0,
};

const SUBTASK_1_DETAIL: Task = {
  ...SUBTASK_1_SUMMARY,
  boardId: BOARD_ID,
  description: null,
  parent: { id: PARENT_TASK_ID, number: 10, title: 'Entregar Fase 3' },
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
    init,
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

describe('Phase 3: task details (subtasks, attachments, comments, history, and counters)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=phase3-csrf-token; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows counters (> 0) and subtask parent indicator on kanban cards and list view', async () => {
    const user = userEvent.setup();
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
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([PARENT_SUMMARY, SUBTASK_1_SUMMARY, SUBTASK_2_SUMMARY]);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}`]);

    // Parent card shows subtask progress (1/2), comments (2), attachments (1)
    expect(await screen.findByText('1 de 2 subtarefas finalizadas')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText('2 comentários')).toBeInTheDocument();
    expect(screen.getByText('1 anexo')).toBeInTheDocument();

    // Subtask cards show ↳ #10
    expect(screen.getAllByText('↳ #10')).toHaveLength(2);

    // Switch to List view -> counters and ↳ #10 also appear
    await user.click(screen.getByRole('button', { name: 'Lista' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByText('1 de 2 subtarefas finalizadas')).toBeInTheDocument();
    expect(screen.getByText('2 comentários')).toBeInTheDocument();
    expect(screen.getByText('1 anexo')).toBeInTheDocument();
    expect(screen.getAllByText('↳ #10')).toHaveLength(2);
  });

  it('manages subtasks: creates, toggles status to DONE/TODO appending to column, and navigates parent <-> subtask', async () => {
    const user = userEvent.setup();
    let subtasks: TaskSummary[] = [SUBTASK_1_SUMMARY, SUBTASK_2_SUMMARY];
    const movePayloads: Array<{ taskId: string; body: Record<string, unknown> }> = [];
    const createPayloads: Array<Record<string, unknown>> = [];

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
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'GET') {
        return jsonResponse([PARENT_SUMMARY, ...subtasks]);
      }
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'POST') {
        const body = (await request?.json()) as Record<string, unknown>;
        createPayloads.push(body);
        const created: Task = {
          id: '01950000-0000-7000-8000-000000000613',
          boardId: BOARD_ID,
          number: 13,
          title: String(body.title),
          description: null,
          statusId: STATUS_TODO.id,
          position: 'a1',
          priority: 'MEDIUM',
          assignee: null,
          dueDate: null,
          labels: [],
          parentId: String(body.parentId),
          parentNumber: 10,
          parent: { id: PARENT_TASK_ID, number: 10, title: 'Entregar Fase 3' },
          subtaskCount: 0,
          subtaskDoneCount: 0,
          commentCount: 0,
          attachmentCount: 0,
          creatorId: USER_ANA.id,
          creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          timeSpentMinutes: 0,
          createdAt: '2026-12-04T12:00:00Z',
          updatedAt: '2026-12-04T12:00:00Z',
          version: 0,
        };
        subtasks = [...subtasks, created];
        return jsonResponse(created, 201);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}` && method === 'GET') {
        return jsonResponse(PARENT_DETAIL);
      }
      if (pathname === `/api/tasks/${SUBTASK_1_ID}` && method === 'GET') {
        return jsonResponse(SUBTASK_1_DETAIL);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/subtasks` && method === 'GET') {
        return jsonResponse(subtasks);
      }
      if (pathname.endsWith('/move') && method === 'POST') {
        const taskId = pathname.split('/')[3]!;
        const body = (await request?.json()) as { statusId: string };
        movePayloads.push({ taskId, body });
        subtasks = subtasks.map((item) =>
          item.id === taskId ? { ...item, statusId: body.statusId } : item,
        );
        const updated = subtasks.find((item) => item.id === taskId)!;
        return jsonResponse({
          ...updated,
          boardId: BOARD_ID,
          description: null,
          parent: { id: PARENT_TASK_ID, number: 10, title: 'Entregar Fase 3' },
          creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
        });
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
        pathname.endsWith('/attachments') ||
        pathname.endsWith('/comments') ||
        pathname.endsWith('/hooks') ||
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${PARENT_TASK_ID}`]);

    const dialog = await screen.findByRole('dialog');
    const progressbar = await within(dialog).findByRole('progressbar');
    expect(progressbar).toHaveAttribute('aria-valuenow', '1');
    expect(progressbar).toHaveAttribute('aria-valuemax', '2');

    // Toggle incomplete subtask -> moves to first DONE status without neighbors
    const todoCheckbox = within(dialog).getByRole('checkbox', {
      name: 'Marcar subtarefa #11 Criar testes de anexos como finalizada',
    });
    expect(todoCheckbox).not.toBeChecked();
    await user.click(todoCheckbox);

    await waitFor(() => {
      expect(movePayloads).toHaveLength(1);
      expect(movePayloads[0]).toEqual({
        taskId: SUBTASK_1_ID,
        body: { statusId: STATUS_DONE.id },
      });
      expect(within(dialog).getByRole('progressbar')).toHaveAttribute(
        'aria-valuenow',
        '2',
      );
    });

    // Quick-create a subtask
    await user.type(
      within(dialog).getByLabelText('Título da nova subtarefa'),
      'Revisar histórico',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));

    await waitFor(() => {
      expect(createPayloads).toHaveLength(1);
      expect(createPayloads[0]).toMatchObject({
        title: 'Revisar histórico',
        parentId: PARENT_TASK_ID,
      });
      expect(within(dialog).getByText('Revisar histórico')).toBeInTheDocument();
    });

    // Click subtask -> navigates drawer to subtask, shows parent back-link, hides nested subtasks
    await user.click(
      within(dialog).getByRole('button', {
        name: '#11 Criar testes de anexos',
      }),
    );

    const backLink = await within(dialog).findByRole('button', {
      name: 'Voltar para a tarefa pai #10 Entregar Fase 3',
    });
    expect(backLink).toBeInTheDocument();
    expect(within(dialog).queryByText('Subtarefas')).not.toBeInTheDocument();

    // Click back-link -> returns to parent task
    await user.click(backLink);
    expect(await within(dialog).findByText('Subtarefas')).toBeInTheDocument();
  });

  it('disables subtask completion checkboxes with a hint when the board has no DONE status', async () => {
    const boardWithoutDone: Board = {
      ...BASE_BOARD,
      statuses: [STATUS_TODO, STATUS_DOING],
    };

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
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(boardWithoutDone);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([PARENT_SUMMARY, SUBTASK_1_SUMMARY]);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}`) return jsonResponse(PARENT_DETAIL);
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/subtasks`) {
        return jsonResponse([SUBTASK_1_SUMMARY]);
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
        pathname.endsWith('/attachments') ||
        pathname.endsWith('/comments') ||
        pathname.endsWith('/hooks') ||
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${PARENT_TASK_ID}`]);

    const checkbox = await screen.findByRole('checkbox', {
      name: 'Marcar subtarefa #11 Criar testes de anexos como finalizada',
    });
    expect(checkbox).toBeDisabled();
    expect(
      screen.getByText(
        'Marque um status como Finalizado nas configurações do quadro para concluir subtarefas.',
      ),
    ).toBeInTheDocument();
  });

  it('reopens a done subtask into the first non-DONE status when board has no TODO status', async () => {
    const user = userEvent.setup();
    const boardWithoutTodo: Board = {
      ...BASE_BOARD,
      statuses: [STATUS_DOING, STATUS_DONE],
    };
    let subtasks: TaskSummary[] = [SUBTASK_2_SUMMARY];
    const movePayloads: Array<{ taskId: string; body: Record<string, unknown> }> = [];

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
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(boardWithoutTodo);
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'GET') {
        return jsonResponse([PARENT_SUMMARY, ...subtasks]);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}` && method === 'GET') {
        return jsonResponse(PARENT_DETAIL);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/subtasks` && method === 'GET') {
        return jsonResponse(subtasks);
      }
      if (pathname.endsWith('/move') && method === 'POST') {
        const taskId = pathname.split('/')[3]!;
        const body = (await request?.json()) as { statusId: string };
        movePayloads.push({ taskId, body });
        subtasks = subtasks.map((item) =>
          item.id === taskId ? { ...item, statusId: body.statusId } : item,
        );
        const updated = subtasks.find((item) => item.id === taskId)!;
        return jsonResponse({
          ...updated,
          boardId: BOARD_ID,
          description: null,
          parent: { id: PARENT_TASK_ID, number: 10, title: 'Entregar Fase 3' },
          creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
        });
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
        pathname.endsWith('/attachments') ||
        pathname.endsWith('/comments') ||
        pathname.endsWith('/hooks') ||
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${PARENT_TASK_ID}`]);

    const reopenCheckbox = await screen.findByRole('checkbox', {
      name: 'Reabrir subtarefa #12 Definir chaves de i18n',
    });
    expect(reopenCheckbox).toBeChecked();
    expect(reopenCheckbox).not.toBeDisabled();

    await user.click(reopenCheckbox);

    await waitFor(() => {
      expect(movePayloads).toEqual([
        { taskId: SUBTASK_2_ID, body: { statusId: STATUS_DOING.id } },
      ]);
    });
  });

  it('disables done subtask checkbox when every board status is DONE', async () => {
    const boardOnlyDone: Board = {
      ...BASE_BOARD,
      statuses: [STATUS_DONE],
    };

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
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(boardOnlyDone);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([PARENT_SUMMARY, SUBTASK_2_SUMMARY]);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}`) return jsonResponse(PARENT_DETAIL);
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/subtasks`) {
        return jsonResponse([SUBTASK_2_SUMMARY]);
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
        pathname.endsWith('/attachments') ||
        pathname.endsWith('/comments') ||
        pathname.endsWith('/hooks') ||
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${PARENT_TASK_ID}`]);

    const checkbox = await screen.findByRole('checkbox', {
      name: 'Reabrir subtarefa #12 Definir chaves de i18n',
    });
    expect(checkbox).toBeChecked();
    expect(checkbox).toBeDisabled();
    expect(
      screen.getByText(
        'Adicione um status não finalizado nas configurações do quadro para reabrir subtarefas.',
      ),
    ).toBeInTheDocument();
  });

  it('validates attachment size client-side, uploads multipart with X-XSRF-TOKEN, links download, and removes attachment', async () => {
    const user = userEvent.setup();
    let attachments: Attachment[] = [];
    let uploadHeaders: Headers | null = null;
    let uploadedFileName: string | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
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
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([PARENT_SUMMARY]);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}`) return jsonResponse(PARENT_DETAIL);
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/attachments` && method === 'GET') {
        return jsonResponse(attachments);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/attachments` && method === 'POST') {
        uploadHeaders = new Headers(init?.headers);
        const body = init?.body as FormData;
        const file = body.get('file') as File;
        uploadedFileName = file.name;
        const created: Attachment = {
          id: '01950000-0000-7000-8000-000000000701',
          taskId: PARENT_TASK_ID,
          fileName: file.name,
          size: file.size,
          contentType: file.type || 'application/octet-stream',
          uploader: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          createdAt: '2026-12-04T11:55:00Z',
        };
        attachments = [created, ...attachments];
        return jsonResponse(created, 201);
      }
      if (
        pathname === '/api/attachments/01950000-0000-7000-8000-000000000701' &&
        method === 'DELETE'
      ) {
        attachments = [];
        return new Response(null, { status: 204 });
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
        pathname.endsWith('/comments') ||
        pathname.endsWith('/hooks') ||
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${PARENT_TASK_ID}`]);

    const fileInput = (await screen.findByLabelText(
      'escolher arquivo',
    )) as HTMLInputElement;

    // Reject oversized and empty files together -> shows BOTH file names without overwriting
    const oversized = new File(['x'], 'huge.bin', { type: 'application/octet-stream' });
    Object.defineProperty(oversized, 'size', { value: MAX_ATTACHMENT_SIZE_BYTES + 1 });
    const emptyFile = new File([], 'empty.txt', { type: 'text/plain' });
    await user.upload(fileInput, [oversized, emptyFile]);

    expect(
      await screen.findByText('huge.bin: O arquivo excede o limite de 25 MB.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('empty.txt: Não é possível enviar um arquivo vazio.'),
    ).toBeInTheDocument();
    expect(uploadedFileName).toBeNull();

    // Upload valid file via drag-and-drop -> sends multipart field 'file' with X-XSRF-TOKEN header
    const validFile = new File(['hello world'], 'spec.txt', { type: 'text/plain' });
    const dropzone = screen.getByText('Arraste arquivos aqui ou').closest('div')!;
    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [validFile],
      },
    });

    const downloadLink = await screen.findByRole('link', { name: 'Baixar spec.txt' });
    expect(downloadLink).toHaveAttribute(
      'href',
      '/api/attachments/01950000-0000-7000-8000-000000000701/content',
    );
    expect(uploadedFileName).toBe('spec.txt');
    expect(uploadHeaders!.get('X-XSRF-TOKEN')).toBe('phase3-csrf-token');

    // Remove attachment via confirm dialog
    await user.click(screen.getByRole('button', { name: 'Remover anexo spec.txt' }));
    await user.click(await screen.findByRole('button', { name: 'Remover anexo' }));

    await waitFor(() => {
      expect(screen.queryByText('spec.txt')).not.toBeInTheDocument();
    });
  });

  it('supports comments CRUD with author/role permissions and displays translated history timeline', async () => {
    const user = userEvent.setup();
    let comments: Comment[] = [
      {
        id: '01950000-0000-7000-8000-000000000801',
        taskId: PARENT_TASK_ID,
        author: { id: USER_BRUNO.id, name: USER_BRUNO.name, avatarUrl: null },
        body: 'Comentário do Bruno',
        createdAt: '2026-12-04T11:30:00Z',
        editedAt: null,
        version: 0,
      },
    ];
    const history: HistoryEntry[] = [
      {
        id: 'h2',
        actor: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
        at: '2026-12-04T11:50:00Z',
        field: 'status',
        oldValue: { id: STATUS_TODO.id, name: 'A fazer' },
        newValue: { id: STATUS_DOING.id, name: 'Em andamento' },
      },
      {
        id: 'h1',
        actor: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
        at: '2026-12-04T11:00:00Z',
        field: 'created',
        oldValue: null,
        newValue: null,
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
      if (pathname === '/api/me') return jsonResponse(USER_ANA);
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
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([PARENT_SUMMARY]);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}`) return jsonResponse(PARENT_DETAIL);
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/comments` && method === 'GET') {
        return jsonResponse(comments);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/comments` && method === 'POST') {
        const body = (await request?.json()) as { body: string };
        const created: Comment = {
          id: '01950000-0000-7000-8000-000000000802',
          taskId: PARENT_TASK_ID,
          author: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          body: body.body,
          createdAt: '2026-12-04T11:55:00Z',
          editedAt: null,
          version: 0,
        };
        comments = [...comments, created];
        return jsonResponse(created, 201);
      }
      if (
        pathname === '/api/comments/01950000-0000-7000-8000-000000000802' &&
        method === 'PATCH'
      ) {
        const body = (await request?.json()) as { body: string; version: number };
        const updated: Comment = {
          ...comments[1]!,
          body: body.body,
          editedAt: '2026-12-04T11:56:00Z',
          version: body.version + 1,
        };
        comments = comments.map((c) => (c.id === updated.id ? updated : c));
        return jsonResponse(updated);
      }
      if (
        pathname === '/api/comments/01950000-0000-7000-8000-000000000802' &&
        method === 'DELETE'
      ) {
        comments = comments.filter(
          (c) => c.id !== '01950000-0000-7000-8000-000000000802',
        );
        return new Response(null, { status: 204 });
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/history` && method === 'GET') {
        return jsonResponse(history);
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
        pathname.endsWith('/hooks')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${PARENT_TASK_ID}`]);

    // Bruno's comment is visible, and MEMBER Ana has NO edit/delete buttons for it
    expect(await screen.findByText('Comentário do Bruno')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar comentário' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir comentário' })).toBeNull();

    // Ana posts her own comment
    await user.type(screen.getByLabelText('Novo comentário'), 'Primeiro texto da Ana');
    await user.click(screen.getByRole('button', { name: 'Comentar' }));
    expect(await screen.findByText('Primeiro texto da Ana')).toBeInTheDocument();

    // Ana edits her comment -> shows "(editado)"
    await user.click(screen.getByRole('button', { name: 'Editar comentário' }));
    const editBox = screen.getByLabelText('Editar texto do comentário');
    await user.clear(editBox);
    await user.type(editBox, 'Texto editado da Ana');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Texto editado da Ana')).toBeInTheDocument();
    expect(screen.getByText('(editado)')).toBeInTheDocument();

    // Ana deletes her comment
    await user.click(screen.getByRole('button', { name: 'Excluir comentário' }));
    await user.click(await screen.findByRole('button', { name: 'Excluir comentário' }));
    await waitFor(() => {
      expect(screen.queryByText('Texto editado da Ana')).not.toBeInTheDocument();
    });

    // Switch to History tab -> translated timeline entries appear
    await user.click(screen.getByRole('tab', { name: 'Histórico' }));
    expect(
      await screen.findByText('Ana Silva mudou o status de A fazer para Em andamento'),
    ).toBeInTheDocument();
    expect(screen.getByText('Ana Silva criou esta tarefa')).toBeInTheDocument();
  });

  it('allows OWNER to delete others comments/attachments without edit button, and surfaces comment.version_conflict', async () => {
    const user = userEvent.setup();
    let comments: Comment[] = [
      {
        id: '01950000-0000-7000-8000-000000000811',
        taskId: PARENT_TASK_ID,
        author: { id: USER_BRUNO.id, name: USER_BRUNO.name, avatarUrl: null },
        body: 'Nota do Bruno',
        createdAt: '2026-12-04T11:30:00Z',
        editedAt: null,
        version: 0,
      },
      {
        id: '01950000-0000-7000-8000-000000000812',
        taskId: PARENT_TASK_ID,
        author: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
        body: 'Nota da Ana',
        createdAt: '2026-12-04T11:35:00Z',
        editedAt: null,
        version: 1,
      },
    ];
    const attachments: Attachment[] = [
      {
        id: '01950000-0000-7000-8000-000000000711',
        taskId: PARENT_TASK_ID,
        fileName: 'bruno-doc.pdf',
        size: 2048,
        contentType: 'application/pdf',
        uploader: { id: USER_BRUNO.id, name: USER_BRUNO.name, avatarUrl: null },
        createdAt: '2026-12-04T11:40:00Z',
      },
    ];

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
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([PARENT_SUMMARY]);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}`) return jsonResponse(PARENT_DETAIL);
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/attachments`) {
        return jsonResponse(attachments);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/comments` && method === 'GET') {
        return jsonResponse(comments);
      }
      if (
        pathname === '/api/comments/01950000-0000-7000-8000-000000000812' &&
        method === 'PATCH'
      ) {
        comments = comments.map((item) =>
          item.id === '01950000-0000-7000-8000-000000000812'
            ? { ...item, body: 'Versão remota', version: 2 }
            : item,
        );
        return jsonResponse({ code: 'comment.version_conflict', status: 409 }, 409);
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
        pathname.endsWith('/hooks') ||
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${PARENT_TASK_ID}`]);

    expect(await screen.findByText('Nota do Bruno')).toBeInTheDocument();

    // OWNER sees remove button on Bruno's attachment
    expect(
      screen.getByRole('button', { name: 'Remover anexo bruno-doc.pdf' }),
    ).toBeInTheDocument();

    // OWNER sees 1 Edit button (only for Ana's own comment) and 2 Delete buttons (both comments)
    expect(screen.getAllByRole('button', { name: 'Editar comentário' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Excluir comentário' })).toHaveLength(2);

    // Trigger 409 comment.version_conflict on Ana's comment -> opens ConflictDialog
    await user.click(screen.getByRole('button', { name: 'Editar comentário' }));
    const editBox = screen.getByLabelText('Editar texto do comentário');
    await user.type(editBox, ' edição local');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const conflictTitle = await screen.findByText('Outra pessoa salvou antes de você');
    const conflictDialog = conflictTitle.closest('[role="dialog"]') as HTMLElement;
    expect(
      within(conflictDialog).getByText('Nota da Ana edição local'),
    ).toBeInTheDocument();

    // Cancel preserves local edit draft
    await user.click(within(conflictDialog).getByRole('button', { name: 'Cancelar' }));
    expect(
      screen.queryByText('Outra pessoa salvou antes de você'),
    ).not.toBeInTheDocument();
    expect(
      (screen.getByLabelText('Editar texto do comentário') as HTMLTextAreaElement).value,
    ).toBe('Nota da Ana edição local');

    // Retry -> Reload fetches fresh version
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    const retryConflictTitle = await screen.findByText(
      'Outra pessoa salvou antes de você',
    );
    const retryConflictDialog = retryConflictTitle.closest(
      '[role="dialog"]',
    ) as HTMLElement;
    await user.click(
      within(retryConflictDialog).getByRole('button', { name: 'Recarregar' }),
    );
    expect(await screen.findByText('Versão remota')).toBeInTheDocument();
  });

  it('renders task description and comments as markdown and supports Write/Preview tabs while editing', async () => {
    const user = userEvent.setup();
    const taskWithMarkdown: Task = {
      ...PARENT_DETAIL,
      description: 'Critério **obrigatório** com [link](https://example.com)',
    };
    const commentWithMarkdown: Comment = {
      id: '01950000-0000-7000-8000-000000000999',
      taskId: PARENT_TASK_ID,
      author: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
      body: 'Comentário com **ênfase**',
      createdAt: '2026-12-03T10:00:00Z',
      editedAt: null,
      version: 0,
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
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([PARENT_SUMMARY]);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}` && method === 'GET') {
        return jsonResponse(taskWithMarkdown);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}/comments` && method === 'GET') {
        return jsonResponse([commentWithMarkdown]);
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
        pathname.endsWith('/attachments') ||
        pathname.endsWith('/subtasks') ||
        pathname.endsWith('/hooks') ||
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${PARENT_TASK_ID}`]);

    const dialog = await screen.findByRole('dialog');
    // Description opens in read mode with rendered markdown
    expect((await within(dialog).findByText('obrigatório')).tagName).toBe('STRONG');
    expect(within(dialog).queryByLabelText('Descrição')).not.toBeInTheDocument();

    // Clicking Edit button opens description textarea
    await user.click(within(dialog).getByRole('button', { name: 'Editar descrição' }));
    expect(within(dialog).getByLabelText('Descrição')).toBeInTheDocument();

    // Comment renders markdown and editing comment exposes Write/Preview tabs
    expect((await within(dialog).findByText('ênfase')).tagName).toBe('STRONG');
    await user.click(within(dialog).getByRole('button', { name: 'Editar comentário' }));
    const editBox = within(dialog).getByLabelText('Editar texto do comentário');
    await user.clear(editBox);
    await user.type(editBox, 'Prévia **segura**');

    const previewTabs = within(dialog).getAllByRole('tab', { name: 'Visualizar' });
    await user.click(previewTabs[0]!);
    expect(within(dialog).getByText('segura').tagName).toBe('STRONG');
  });
});
