import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import type { Board } from '@/features/boards/api/boardsApi';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import type { Task, TaskSummary } from '../api/tasksApi';
import { getTaskPagePath } from '../lib/taskRoutes';

const USER_ANA = {
  id: '01950000-0000-7000-8000-000000000001',
  email: 'ana@opendashboard.dev',
  name: 'Ana Silva',
  avatarUrl: null,
  locale: 'pt-BR',
};

const TEAM_ID = '01950000-0000-7000-8000-000000000101';
const BOARD_ID = '01950000-0000-7000-8000-000000000301';
const OTHER_BOARD_ID = '01950000-0000-7000-8000-000000000399';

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
const SUBTASK_ID = '01950000-0000-7000-8000-000000000611';

const PARENT_SUMMARY: TaskSummary = {
  id: PARENT_TASK_ID,
  number: 10,
  title: 'Entregar página cheia',
  statusId: STATUS_DOING.id,
  position: 'a0',
  priority: 'HIGH',
  assignee: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  dueDate: null,
  labels: [],
  parentId: null,
  parentNumber: null,
  subtaskCount: 1,
  subtaskDoneCount: 0,
  commentCount: 0,
  attachmentCount: 0,
  creatorId: USER_ANA.id,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-04T11:00:00Z',
  version: 2,
};

const SUBTASK_SUMMARY: TaskSummary = {
  id: SUBTASK_ID,
  number: 11,
  title: 'Ajustar trilha da subtarefa',
  statusId: STATUS_TODO.id,
  position: 'a0',
  priority: 'MEDIUM',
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
  createdAt: '2026-12-02T12:00:00Z',
  updatedAt: '2026-12-04T10:00:00Z',
  version: 0,
};

const PARENT_TASK: Task = {
  ...PARENT_SUMMARY,
  boardId: BOARD_ID,
  description: 'Descrição da tarefa principal',
  parent: null,
  creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  timeSpentMinutes: 0,
};

const SUBTASK_DETAIL: Task = {
  ...SUBTASK_SUMMARY,
  boardId: BOARD_ID,
  description: 'Descrição da subtarefa',
  parent: {
    id: PARENT_TASK_ID,
    number: 10,
    title: 'Entregar página cheia',
  },
  creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  timeSpentMinutes: 0,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function problemResponse(status: number, code: string, detail: string): Response {
  return new Response(
    JSON.stringify({
      type: `https://opendashboard.dev/problems/${code}`,
      title: code,
      status,
      detail,
      code,
    }),
    {
      status,
      headers: { 'Content-Type': 'application/problem+json' },
    },
  );
}

function getRequestInfo(input: RequestInfo | URL, init?: RequestInit) {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  const parsed = new URL(raw, 'http://localhost');
  const method = (
    init?.method ?? (input instanceof Request ? input.method : 'GET')
  ).toUpperCase();
  return {
    pathname: parsed.pathname,
    method,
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

function setupCommonMocks(
  overrides?: (
    pathname: string,
    method: string,
    request: Request | null,
  ) => Promise<Response | undefined> | Response | undefined,
) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const { pathname, method, request } = getRequestInfo(input, init);
    const custom = await overrides?.(pathname, method, request);
    if (custom) {
      return custom;
    }
    if (pathname === '/api/me') return jsonResponse(USER_ANA);
    if (pathname === '/api/teams') {
      return jsonResponse([
        {
          id: TEAM_ID,
          name: 'Engenharia',
          myRole: 'OWNER',
          memberCount: 1,
          createdAt: '2026-12-01T12:00:00Z',
        },
      ]);
    }
    if (pathname === `/api/teams/${TEAM_ID}`) {
      return jsonResponse({
        id: TEAM_ID,
        name: 'Engenharia',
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
    if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
    if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
      return jsonResponse([PARENT_SUMMARY]);
    }
    if (pathname === `/api/tasks/${PARENT_TASK_ID}` && method === 'GET') {
      return jsonResponse(PARENT_TASK);
    }
    if (pathname === `/api/tasks/${SUBTASK_ID}` && method === 'GET') {
      return jsonResponse(SUBTASK_DETAIL);
    }
    if (pathname === `/api/tasks/${PARENT_TASK_ID}/subtasks`) {
      return jsonResponse([SUBTASK_SUMMARY]);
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
}

describe('Task full-screen links and TaskPage', () => {
  const initialTitle = 'OpenDashboard';

  beforeEach(async () => {
    localStorage.clear();
    document.title = initialTitle;
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=test-csrf; path=/';
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.title = initialTitle;
  });

  it('links kanban card #number to full page and keeps title button opening drawer with full-page header links', async () => {
    const user = userEvent.setup();
    setupCommonMocks();

    const expectedHref = getTaskPagePath(TEAM_ID, BOARD_ID, PARENT_TASK_ID);
    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}`]);

    const cardTitleButton = await screen.findByRole('button', {
      name: 'Entregar página cheia',
    });
    const numberLink = screen.getByRole('link', {
      name: '#10 Entregar página cheia (abre em nova aba)',
    });
    expect(numberLink).toHaveAttribute('href', expectedHref);
    expect(numberLink).toHaveAttribute('target', '_blank');
    expect(numberLink).toHaveAttribute('rel', 'noopener');

    // Clicking card title still opens the drawer
    await user.click(cardTitleButton);
    const dialog = await screen.findByRole('dialog');

    const headerTitleLink = await within(dialog).findByRole('link', {
      name: /#10\s*Entregar página cheia\s*\(abre em nova aba\)/,
    });
    expect(headerTitleLink).toHaveAttribute('href', expectedHref);
    expect(headerTitleLink).toHaveAttribute('target', '_blank');
    expect(headerTitleLink).toHaveAttribute('rel', 'noopener');

    const maximizeLink = within(dialog).getByRole('link', {
      name: 'Abrir em tela cheia',
    });
    expect(maximizeLink).toHaveAttribute('href', expectedHref);
    expect(maximizeLink).toHaveAttribute('target', '_blank');
    expect(maximizeLink).toHaveAttribute('rel', 'noopener');
  });

  it('renders full TaskPage, updates and restores document.title, and edits title with Enter committing PATCH + version', async () => {
    const user = userEvent.setup();
    let currentTask: Task = { ...PARENT_TASK };
    const patchPayloads: Array<{ title?: string; version: number }> = [];

    setupCommonMocks(async (pathname, method, request) => {
      if (pathname === `/api/tasks/${PARENT_TASK_ID}` && method === 'GET') {
        return jsonResponse(currentTask);
      }
      if (pathname === `/api/tasks/${PARENT_TASK_ID}` && method === 'PATCH') {
        const body = (await request?.json()) as { title?: string; version: number };
        patchPayloads.push(body);
        currentTask = {
          ...currentTask,
          title: body.title ?? currentTask.title,
          version: currentTask.version + 1,
        };
        return jsonResponse(currentTask);
      }
      return undefined;
    });

    const { unmount } = renderApp([getTaskPagePath(TEAM_ID, BOARD_ID, PARENT_TASK_ID)]);

    const titleTextarea = (await screen.findByRole('textbox', {
      name: 'Título',
    })) as HTMLTextAreaElement;
    expect(titleTextarea.value).toBe('Entregar página cheia');
    expect(screen.getByText('Detalhes')).toBeInTheDocument();
    expect(screen.getByText('Descrição da tarefa principal')).toBeInTheDocument();

    const breadcrumb = screen.getByRole('navigation', { name: 'Caminho de navegação' });
    expect(within(breadcrumb).getByRole('link', { name: 'Sprint 3' })).toHaveAttribute(
      'href',
      `/teams/${TEAM_ID}/boards/${BOARD_ID}`,
    );

    await waitFor(() => {
      expect(document.title).toBe('#10 Entregar página cheia · OpenDashboard');
    });

    // Replace title including a newline -> converted to space, Enter commits via blur + PATCH
    await user.clear(titleTextarea);
    fireEvent.change(titleTextarea, {
      target: { value: 'Título longo\nem duas linhas' },
    });
    expect(titleTextarea.value).toBe('Título longo em duas linhas');

    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(patchPayloads).toEqual([
        { title: 'Título longo em duas linhas', version: 2 },
      ]);
    });

    await waitFor(() => {
      expect(document.title).toBe('#10 Título longo em duas linhas · OpenDashboard');
    });

    unmount();
    expect(document.title).toBe(initialTitle);
  });

  it('shows not found state for 404 task without leaking data', async () => {
    setupCommonMocks((pathname, method) => {
      if (pathname === `/api/tasks/${PARENT_TASK_ID}` && method === 'GET') {
        return problemResponse(404, 'resource.not_found', 'Not found');
      }
      return undefined;
    });

    renderApp([getTaskPagePath(TEAM_ID, BOARD_ID, PARENT_TASK_ID)]);

    expect(
      await screen.findByRole('heading', { name: 'Tarefa não encontrada' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar ao quadro' })).toHaveAttribute(
      'href',
      `/teams/${TEAM_ID}/boards/${BOARD_ID}`,
    );
  });

  it('shows not found state when task belongs to a different board', async () => {
    setupCommonMocks((pathname, method) => {
      if (pathname === `/api/tasks/${PARENT_TASK_ID}` && method === 'GET') {
        return jsonResponse({
          ...PARENT_TASK,
          boardId: OTHER_BOARD_ID,
          title: 'Segredo de outro quadro',
        });
      }
      return undefined;
    });

    renderApp([getTaskPagePath(TEAM_ID, BOARD_ID, PARENT_TASK_ID)]);

    expect(
      await screen.findByRole('heading', { name: 'Tarefa não encontrada' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Segredo de outro quadro')).not.toBeInTheDocument();
  });

  it('deletes the task and navigates back to the board', async () => {
    const user = userEvent.setup();
    let deleted = false;

    setupCommonMocks((pathname, method) => {
      if (pathname === `/api/tasks/${PARENT_TASK_ID}` && method === 'DELETE') {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse(deleted ? [] : [PARENT_SUMMARY]);
      }
      return undefined;
    });

    renderApp([getTaskPagePath(TEAM_ID, BOARD_ID, PARENT_TASK_ID)]);

    await screen.findByRole('textbox', { name: 'Título' });
    await user.click(screen.getByRole('button', { name: 'Excluir tarefa' }));

    const confirmDialog = await screen.findByRole('dialog');
    await user.click(
      within(confirmDialog).getByRole('button', { name: 'Excluir tarefa' }),
    );

    expect(await screen.findByRole('heading', { name: 'Sprint 3' })).toBeInTheDocument();
    expect(deleted).toBe(true);
  });

  it('navigates to subtask page in the same tab without leaking draft from parent task', async () => {
    const user = userEvent.setup();
    setupCommonMocks();

    renderApp([getTaskPagePath(TEAM_ID, BOARD_ID, PARENT_TASK_ID)]);

    const parentTitle = (await screen.findByRole('textbox', {
      name: 'Título',
    })) as HTMLTextAreaElement;
    // Start typing a draft without blurring/saving by editing description first
    await user.click(screen.getByRole('button', { name: 'Editar descrição' }));
    const descField = await screen.findByLabelText('Descrição');
    await user.type(descField, ' rascunho não salvo');

    // Click subtask button to navigate in the same tab
    const subtaskButton = await screen.findByRole('button', {
      name: /#11\s*Ajustar trilha da subtarefa/,
    });
    await user.click(subtaskButton);

    await waitFor(() => {
      const currentTitle = screen.getByRole('textbox', {
        name: 'Título',
      }) as HTMLTextAreaElement;
      expect(currentTitle.value).toBe('Ajustar trilha da subtarefa');
    });

    // Draft from parent did not leak; subtask description is shown in read mode
    expect(screen.getByText('Descrição da subtarefa')).toBeInTheDocument();
    expect(screen.queryByText(/rascunho não salvo/)).not.toBeInTheDocument();
    expect(parentTitle).not.toBeInTheDocument();

    // Breadcrumb shows Board / #10 Parent / #11
    const breadcrumb = screen.getByRole('navigation', { name: 'Caminho de navegação' });
    expect(
      within(breadcrumb).getByRole('link', { name: /#10\s*Entregar página cheia/ }),
    ).toHaveAttribute('href', getTaskPagePath(TEAM_ID, BOARD_ID, PARENT_TASK_ID));
  });
});
