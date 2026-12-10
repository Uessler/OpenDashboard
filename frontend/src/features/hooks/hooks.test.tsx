import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import type { Board } from '@/features/boards/api/boardsApi';
import type { Task, TaskSummary } from '@/features/tasks/api/tasksApi';
import type { Member } from '@/features/teams/api/teamsApi';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import type { Hook } from './api/hooksApi';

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

const USER_CARLA = {
  id: '01950000-0000-7000-8000-000000000003',
  email: 'carla@opendashboard.dev',
  name: 'Carla Lima',
  avatarUrl: null,
  locale: 'pt-BR',
};

const TEAM_ID = '01950000-0000-7000-8000-000000000101';
const BOARD_ID = '01950000-0000-7000-8000-000000000301';
const TASK_ID = '01950000-0000-7000-8000-000000000620';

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
  name: 'Sprint 4',
  description: null,
  statuses: [STATUS_TODO, STATUS_DOING, STATUS_DONE],
  labels: [],
  version: 0,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
};

const TEAM_MEMBERS: Member[] = [
  {
    userId: USER_ANA.id,
    name: USER_ANA.name,
    email: USER_ANA.email,
    avatarUrl: null,
    role: 'OWNER',
    joinedAt: '2026-12-01T12:00:00Z',
  },
  {
    userId: USER_BRUNO.id,
    name: USER_BRUNO.name,
    email: USER_BRUNO.email,
    avatarUrl: null,
    role: 'MEMBER',
    joinedAt: '2026-12-01T12:05:00Z',
  },
];

const TASK_SUMMARY: TaskSummary = {
  id: TASK_ID,
  number: 20,
  title: 'Configurar notificações',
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

const TASK_DETAIL: Task = {
  ...TASK_SUMMARY,
  boardId: BOARD_ID,
  description: 'Notificar equipe ao concluir.',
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

describe('Phase 4: notification hooks in create modal and task drawer', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=phase4-csrf-token; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('adds hooks in CreateTaskDialog with current user pre-selected and sends hooks[] on POST', async () => {
    const user = userEvent.setup();
    let createdPayload: Record<string, unknown> | null = null;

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
      if (pathname === `/api/teams/${TEAM_ID}/members`) {
        return jsonResponse(TEAM_MEMBERS);
      }
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'GET') {
        return jsonResponse([]);
      }
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'POST') {
        createdPayload = (await request?.json()) as Record<string, unknown>;
        return jsonResponse(
          {
            ...TASK_DETAIL,
            title: String(createdPayload.title),
          },
          201,
        );
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}`]);

    await user.click(await screen.findByRole('button', { name: 'Nova tarefa' }));
    const dialog = await screen.findByRole('dialog');

    await user.type(within(dialog).getByLabelText('Título'), 'Publicar release');

    // Expand collapsible Notifications section
    const toggleBtn = within(dialog).getByRole('button', { name: 'Notificações' });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');

    // Add a hook -> current user (Ana) is pre-selected, target defaults to DONE
    await user.click(
      within(dialog).getByRole('button', { name: 'Adicionar notificação' }),
    );
    const anaCheckbox = within(dialog).getByRole('checkbox', {
      name: 'Ana Silva (você)',
    });
    const brunoCheckbox = within(dialog).getByRole('checkbox', {
      name: 'Bruno Costa',
    });
    expect(anaCheckbox).toHaveAttribute('aria-checked', 'true');
    expect(brunoCheckbox).toHaveAttribute('aria-checked', 'false');

    // Select Bruno too
    await user.click(brunoCheckbox);
    expect(brunoCheckbox).toHaveAttribute('aria-checked', 'true');

    // Submit form -> sends hooks[] in POST
    await user.click(within(dialog).getByRole('button', { name: 'Criar tarefa' }));

    await waitFor(() => {
      expect(createdPayload).not.toBeNull();
    });
    expect(createdPayload).toMatchObject({
      title: 'Publicar release',
      hooks: [
        {
          channel: 'EMAIL',
          trigger: 'STATUS_CHANGED_TO',
          targetStatusId: STATUS_DONE.id,
          recipientIds: [USER_ANA.id, USER_BRUNO.id],
        },
      ],
    });
  });

  it('lets task creator list, create, edit, toggle, delete hooks, displays former members struck through, and handles 409 conflict', async () => {
    const user = userEvent.setup();
    let hooks: Hook[] = [
      {
        id: '01950000-0000-7000-8000-000000000901',
        taskId: TASK_ID,
        trigger: 'STATUS_CHANGED_TO',
        targetStatusId: STATUS_DONE.id,
        channel: 'EMAIL',
        active: true,
        recipients: [
          {
            userId: USER_ANA.id,
            name: USER_ANA.name,
            avatarUrl: null,
            isMember: true,
          },
          {
            userId: USER_CARLA.id,
            name: USER_CARLA.name,
            avatarUrl: null,
            isMember: false,
          },
        ],
        version: 1,
        createdAt: '2026-12-03T12:00:00Z',
      },
    ];
    let patchCount = 0;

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
      if (pathname === `/api/teams/${TEAM_ID}/members`) {
        return jsonResponse(TEAM_MEMBERS);
      }
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([TASK_SUMMARY]);
      }
      if (pathname === `/api/tasks/${TASK_ID}`) return jsonResponse(TASK_DETAIL);
      if (pathname === `/api/tasks/${TASK_ID}/hooks` && method === 'GET') {
        return jsonResponse(hooks);
      }
      if (pathname === `/api/tasks/${TASK_ID}/hooks` && method === 'POST') {
        const body = (await request?.json()) as {
          trigger: 'STATUS_CHANGED_TO' | 'ANY_CHANGE';
          targetStatusId: string | null;
          recipientIds: string[];
        };
        const created: Hook = {
          id: '01950000-0000-7000-8000-000000000902',
          taskId: TASK_ID,
          trigger: body.trigger,
          targetStatusId: body.targetStatusId,
          channel: 'EMAIL',
          active: true,
          recipients: body.recipientIds.map((id) => {
            const member = TEAM_MEMBERS.find((m) => m.userId === id)!;
            return {
              userId: member.userId,
              name: member.name,
              avatarUrl: null,
              isMember: true,
            };
          }),
          version: 0,
          createdAt: '2026-12-04T12:00:00Z',
        };
        hooks = [...hooks, created];
        return jsonResponse(created, 201);
      }
      if (
        pathname === '/api/hooks/01950000-0000-7000-8000-000000000901' &&
        method === 'PATCH'
      ) {
        patchCount += 1;
        const body = (await request?.json()) as {
          active?: boolean;
          recipientIds?: string[];
          version: number;
        };
        if (patchCount === 1) {
          // Simulate 409 version conflict on first toggle
          hooks = hooks.map((item) =>
            item.id === '01950000-0000-7000-8000-000000000901'
              ? { ...item, active: false, version: 2 }
              : item,
          );
          return jsonResponse({ code: 'hook.version_conflict', status: 409 }, 409);
        }
        expect(body.version).toBe(2);
        const updated: Hook = {
          ...hooks[0]!,
          active: body.active ?? hooks[0]!.active,
          recipients: body.recipientIds
            ? body.recipientIds.map((id) => {
                const member = TEAM_MEMBERS.find((m) => m.userId === id)!;
                return {
                  userId: member.userId,
                  name: member.name,
                  avatarUrl: null,
                  isMember: true,
                };
              })
            : hooks[0]!.recipients,
          version: 3,
        };
        hooks = hooks.map((item) => (item.id === updated.id ? updated : item));
        return jsonResponse(updated);
      }
      if (
        pathname === '/api/hooks/01950000-0000-7000-8000-000000000902' &&
        method === 'DELETE'
      ) {
        hooks = hooks.filter(
          (item) => item.id !== '01950000-0000-7000-8000-000000000902',
        );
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
        pathname.endsWith('/attachments') ||
        pathname.endsWith('/comments') ||
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`]);

    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText('Quando movida para Concluído'),
    ).toBeInTheDocument();

    // Former member Carla is rendered struck through with hint
    const carlaName = within(dialog).getByText('Carla Lima');
    expect(carlaName).toHaveClass('line-through');
    expect(within(dialog).getByText('(não está mais na equipe)')).toBeInTheDocument();

    // First toggle hits 409 -> opens ConflictDialog, and Reload fetches fresh state (paused, version 2)
    await user.click(
      within(dialog).getByRole('switch', {
        name: 'Ativar ou pausar notificação: Quando movida para Concluído',
      }),
    );
    expect(
      await screen.findByText('Outra pessoa salvou antes de você'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Recarregar' }));
    await waitFor(() => {
      expect(within(dialog).getByText('Pausada')).toBeInTheDocument();
    });

    // Edit hook -> automatically unselects former member and shows note; save updates to version 3
    await user.click(
      within(dialog).getByRole('button', {
        name: 'Editar notificação: Quando movida para Concluído',
      }),
    );
    expect(
      within(dialog).getByText(
        'Destinatários que saíram da equipe foram desmarcados automaticamente.',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Bruno Costa' }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(within(dialog).getByText('Bruno Costa')).toBeInTheDocument();
      expect(within(dialog).queryByText('Carla Lima')).not.toBeInTheDocument();
    });

    // Create a second hook and then delete it
    await user.click(
      within(dialog).getByRole('button', { name: 'Adicionar notificação' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(
        within(dialog).getAllByRole('button', {
          name: 'Excluir notificação: Quando movida para Concluído',
        }),
      ).toHaveLength(2);
    });

    const deleteButtons = within(dialog).getAllByRole('button', {
      name: 'Excluir notificação: Quando movida para Concluído',
    });
    await user.click(deleteButtons[1]!);
    const confirmDelete = await screen.findByRole('button', {
      name: 'Excluir notificação',
    });
    await user.click(confirmDelete);

    await waitFor(() => {
      expect(
        within(dialog).getAllByRole('button', {
          name: 'Excluir notificação: Quando movida para Concluído',
        }),
      ).toHaveLength(1);
    });
  });

  it('hides Notifications section and does not fetch /hooks when current user is not the task creator (even if OWNER)', async () => {
    const hooksRequested = vi.fn();
    const taskCreatedByBruno: Task = {
      ...TASK_DETAIL,
      creatorId: USER_BRUNO.id,
      creator: { id: USER_BRUNO.id, name: USER_BRUNO.name, avatarUrl: null },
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
      if (pathname === `/api/teams/${TEAM_ID}/members`) {
        return jsonResponse(TEAM_MEMBERS);
      }
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([TASK_SUMMARY]);
      }
      if (pathname === `/api/tasks/${TASK_ID}`) return jsonResponse(taskCreatedByBruno);
      if (pathname === `/api/tasks/${TASK_ID}/hooks`) {
        hooksRequested();
        return jsonResponse({ code: 'hook.forbidden', status: 403 }, 403);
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
        pathname.endsWith('/history')
      ) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`]);

    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByDisplayValue('Configurar notificações'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText('Notificações')).not.toBeInTheDocument();
    expect(hooksRequested).not.toHaveBeenCalled();
  });

  it('validates empty recipients client-side and surfaces backend hook.* errors on task creation', async () => {
    const user = userEvent.setup();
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
      if (pathname === `/api/teams/${TEAM_ID}/members`) {
        return jsonResponse(TEAM_MEMBERS);
      }
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'GET') {
        return jsonResponse([]);
      }
      if (pathname === `/api/boards/${BOARD_ID}/tasks` && method === 'POST') {
        return jsonResponse({ code: 'hook.recipient_not_member', status: 400 }, 400);
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    });

    renderApp([`/teams/${TEAM_ID}/boards/${BOARD_ID}`]);

    await user.click(await screen.findByRole('button', { name: 'Nova tarefa' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Título'), 'Tarefa com hook inválido');

    await user.click(within(dialog).getByRole('button', { name: 'Notificações' }));
    await user.click(
      within(dialog).getByRole('button', { name: 'Adicionar notificação' }),
    );

    // Uncheck pre-selected user -> client-side validation prevents POST
    const anaCheckbox = within(dialog).getByRole('checkbox', {
      name: 'Ana Silva (você)',
    });
    await user.click(anaCheckbox);
    await user.click(within(dialog).getByRole('button', { name: 'Criar tarefa' }));
    expect(
      await within(dialog).findByText('Selecione pelo menos um destinatário.'),
    ).toBeInTheDocument();

    // Re-check user and submit -> backend 400 hook.recipient_not_member shown translated
    await user.click(anaCheckbox);
    await user.click(within(dialog).getByRole('button', { name: 'Criar tarefa' }));
    expect(
      await within(dialog).findByText(
        'Todos os destinatários precisam ser membros ativos desta equipe.',
      ),
    ).toBeInTheDocument();
  });
});
