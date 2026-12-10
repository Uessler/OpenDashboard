import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/app/providers';
import { AppRoutes } from '@/app/router';
import type { Board } from '@/features/boards/api/boardsApi';
import i18n from '@/locales/i18n';
import { createAppQueryClient } from '@/shared/api/queryClient';
import {
  type HistoryEntry,
  type Task,
  type TaskSummary,
  type TaskTime,
  taskTimeQueryKey,
  type TimeEntry,
} from '../api/tasksApi';
import { formatHistoryEntryMessage } from '../lib/formatHistoryEntry';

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
const TASK_ID = '01950000-0000-7000-8000-000000000610';

const STATUS_TODO = {
  id: '01950000-0000-7000-8000-000000000401',
  name: 'A fazer',
  category: 'TODO' as const,
  countsAsDelivery: true,
  position: 'a0',
  version: 0,
};

const BASE_BOARD: Board = {
  id: BOARD_ID,
  teamId: TEAM_ID,
  name: 'Sprint 8',
  description: null,
  statuses: [STATUS_TODO],
  labels: [],
  version: 0,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
};

const TASK_SUMMARY: TaskSummary = {
  id: TASK_ID,
  number: 8,
  title: 'Implementar registro de tempo',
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
  version: 0,
};

const TASK_DETAIL: Task = {
  ...TASK_SUMMARY,
  boardId: BOARD_ID,
  description: null,
  parent: null,
  creator: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
  timeSpentMinutes: 330,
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

describe('TaskTimeSection and time_entry history formatting', () => {
  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('pt-BR');
    document.cookie = 'XSRF-TOKEN=test-csrf; path=/';
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs time with quick-add shortcuts, enforces edit-by-author only, handles 409 conflict, deletes entry, and warns on task delete', async () => {
    const user = userEvent.setup();
    let entries: TimeEntry[] = [
      {
        id: 'te-ana',
        taskId: TASK_ID,
        user: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
        minutes: 120,
        workedOn: '2026-12-10',
        note: 'Backend e testes',
        createdAt: '2026-12-10T10:00:00Z',
        updatedAt: '2026-12-10T10:00:00Z',
        version: 1,
      },
      {
        id: 'te-beto',
        taskId: TASK_ID,
        user: { id: USER_BETO.id, name: USER_BETO.name, avatarUrl: null },
        minutes: 60,
        workedOn: '2026-12-09',
        note: null,
        createdAt: '2026-12-09T10:00:00Z',
        updatedAt: '2026-12-09T10:00:00Z',
        version: 0,
      },
    ];
    const postPayloads: Array<Record<string, unknown>> = [];
    let patchCalls = 0;

    function buildTaskTime(): TaskTime {
      const ownMinutes = entries.reduce((sum, item) => sum + item.minutes, 0);
      const subtaskMinutes = 150;
      return {
        entries,
        ownMinutes,
        subtaskMinutes,
        totalMinutes: ownMinutes + subtaskMinutes,
      };
    }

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
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([TASK_SUMMARY]);
      }
      if (pathname === `/api/tasks/${TASK_ID}`) return jsonResponse(TASK_DETAIL);
      if (pathname === `/api/tasks/${TASK_ID}/time-entries` && method === 'GET') {
        return jsonResponse(buildTaskTime());
      }
      if (pathname === `/api/tasks/${TASK_ID}/time-entries` && method === 'POST') {
        const body = (await request?.json()) as {
          minutes: number;
          workedOn: string;
          note: string | null;
        };
        postPayloads.push(body);
        const created: TimeEntry = {
          id: 'te-new',
          taskId: TASK_ID,
          user: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          minutes: body.minutes,
          workedOn: body.workedOn,
          note: body.note,
          createdAt: '2026-12-10T12:00:00Z',
          updatedAt: '2026-12-10T12:00:00Z',
          version: 0,
        };
        entries = [created, ...entries];
        return jsonResponse(created, 201);
      }
      if (pathname === '/api/time-entries/te-ana' && method === 'PATCH') {
        patchCalls += 1;
        if (patchCalls === 1) {
          entries = entries.map((item) =>
            item.id === 'te-ana' ? { ...item, minutes: 180, version: 2 } : item,
          );
          return jsonResponse({ code: 'time_entry.version_conflict', status: 409 }, 409);
        }
        return jsonResponse(entries.find((item) => item.id === 'te-ana')!);
      }
      if (pathname === '/api/time-entries/te-beto' && method === 'DELETE') {
        entries = entries.filter((item) => item.id !== 'te-beto');
        return new Response(null, { status: 204 });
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

    const dialog = await screen.findByRole('dialog');
    // Shows total (5h 30m) and breakdown with subtasks
    expect(
      await within(dialog).findByText('3h nesta tarefa + 2h 30m nas subtarefas'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('5h 30m')).toBeInTheDocument();

    // Only author's entry has Edit button; OWNER can delete both entries
    expect(
      within(dialog).getAllByRole('button', { name: /^Editar registro/ }),
    ).toHaveLength(1);
    expect(
      within(dialog).getAllByRole('button', { name: /^Apagar registro/ }),
    ).toHaveLength(2);

    // Quick-add shortcuts sum up: 30m + 1h = 1h 30m with live preview "= 1h 30m"
    await user.click(within(dialog).getByRole('button', { name: /^30m/ }));
    await user.click(within(dialog).getByRole('button', { name: /^1h/ }));
    const durationInput = within(dialog).getByLabelText('Duração') as HTMLInputElement;
    expect(durationInput.value).toBe('1h 30m');
    expect(within(dialog).getByText('= 1h 30m')).toBeInTheDocument();

    await user.type(
      within(dialog).getByPlaceholderText('Observação (opcional)'),
      'Revisão final',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Registrar' }));

    await waitFor(() => {
      expect(postPayloads).toHaveLength(1);
      expect(postPayloads[0]).toMatchObject({
        minutes: 90,
        note: 'Revisão final',
      });
    });

    // Unitless number shows missing_unit hint
    await user.type(durationInput, '90');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar' }));
    expect(
      await within(dialog).findByText('Diga h ou m: 1h 30m ou 90m.'),
    ).toBeInTheDocument();

    // Edit Ana's original 2h entry -> triggers 409 ConflictDialog -> Reload fetches updated 3h
    await user.click(
      within(dialog).getByRole('button', { name: /^Editar registro de 2h/ }),
    );
    const editDurationInputs = within(dialog).getAllByLabelText(
      'Duração',
    ) as HTMLInputElement[];
    const editDuration = editDurationInputs[1]!;
    await user.clear(editDuration);
    await user.type(editDuration, '2h 30m');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    const conflictTitle = await screen.findByText('Outra pessoa salvou antes de você');
    const conflictDialog = conflictTitle.closest('[role="dialog"]') as HTMLElement;
    expect(within(conflictDialog).getByText(/2h 30m/)).toBeInTheDocument();

    await user.click(within(conflictDialog).getByRole('button', { name: 'Recarregar' }));
    await waitFor(() => {
      expect(within(dialog).getByText('3h')).toBeInTheDocument();
    });

    // OWNER deletes Beto's entry -> accessible label & confirmation name Beto
    const betoDeleteBtn = within(dialog).getByRole('button', {
      name: /^Apagar registro de 1h de Beto Costa em/,
    });
    await user.click(betoDeleteBtn);
    const confirmDeleteEntry = await screen.findByRole('dialog', {
      name: 'Apagar registro de tempo',
    });
    expect(
      within(confirmDeleteEntry).getByText(/o registro de 1h de Beto Costa em/),
    ).toBeInTheDocument();
    await user.click(
      within(confirmDeleteEntry).getByRole('button', { name: 'Apagar registro' }),
    );
    await waitFor(() => {
      expect(within(dialog).queryByText('Beto Costa')).not.toBeInTheDocument();
    });

    // Task delete dialog mentions logged time that will be lost
    await user.click(within(dialog).getByRole('button', { name: 'Excluir tarefa' }));
    const deleteTaskDialog = await screen.findByRole('dialog', {
      name: 'Excluir tarefa',
    });
    expect(
      within(deleteTaskDialog).getByText(
        /O tempo registrado nela \(5h 30m\) também será apagado/,
      ),
    ).toBeInTheDocument();
  });

  it('formats time_entry history events safely in pt-BR including other owner and malformed values', async () => {
    await i18n.changeLanguage('pt-BR');
    const t = i18n.t.bind(i18n);

    const logged: HistoryEntry = {
      id: 'h1',
      actor: { id: USER_ANA.id, name: 'Ana', avatarUrl: null },
      at: '2026-12-10T10:00:00Z',
      field: 'time_entry',
      oldValue: null,
      newValue: {
        id: 'te1',
        userId: USER_ANA.id,
        userName: 'Ana',
        minutes: 120,
        workedOn: '2026-12-10',
      } as unknown as HistoryEntry['newValue'],
    };
    expect(formatHistoryEntryMessage(logged, t, 'pt-BR')).toMatch(
      /^Ana registrou 2h em 10/,
    );

    const editedDuration: HistoryEntry = {
      ...logged,
      id: 'h2',
      oldValue: {
        id: 'te1',
        userId: USER_ANA.id,
        userName: 'Ana',
        minutes: 120,
        workedOn: '2026-12-10',
      } as unknown as HistoryEntry['oldValue'],
      newValue: {
        id: 'te1',
        userId: USER_ANA.id,
        userName: 'Ana',
        minutes: 180,
        workedOn: '2026-12-10',
      } as unknown as HistoryEntry['newValue'],
    };
    expect(formatHistoryEntryMessage(editedDuration, t, 'pt-BR')).toBe(
      'Ana alterou um registro de tempo de 2h para 3h',
    );

    const removedOther: HistoryEntry = {
      ...logged,
      id: 'h3',
      oldValue: {
        id: 'te2',
        userId: USER_BETO.id,
        userName: 'Beto',
        minutes: 120,
        workedOn: '2026-12-10',
      } as unknown as HistoryEntry['oldValue'],
      newValue: null,
    };
    expect(formatHistoryEntryMessage(removedOther, t, 'pt-BR')).toMatch(
      /^Ana removeu 2h de Beto \(10/,
    );

    const malformed: HistoryEntry = {
      ...logged,
      id: 'h4',
      oldValue: 'unexpected' as unknown as HistoryEntry['oldValue'],
      newValue: null,
    };
    expect(formatHistoryEntryMessage(malformed, t, 'pt-BR')).toBe(
      'Ana atualizou a tarefa',
    );
  });

  it('sends captured snapshot version on 409 even after live list updates, exits cleanly if entry is deleted remotely, handles keyboard/focus and invalid quick-add', async () => {
    const user = userEvent.setup();
    let entries: TimeEntry[] = [
      {
        id: 'te-ana',
        taskId: TASK_ID,
        user: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
        minutes: 60,
        workedOn: '2026-12-10',
        note: 'Inicial',
        createdAt: '2026-12-10T10:00:00Z',
        updatedAt: '2026-12-10T10:00:00Z',
        version: 1,
      },
    ];
    const sentVersions: number[] = [];

    function buildTaskTime(): TaskTime {
      const ownMinutes = entries.reduce((sum, item) => sum + item.minutes, 0);
      return {
        entries,
        ownMinutes,
        subtaskMinutes: 0,
        totalMinutes: ownMinutes,
      };
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const { pathname, method, request } = getRequestInfo(input, init);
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
      if (pathname === `/api/teams/${TEAM_ID}/boards`) return jsonResponse([]);
      if (pathname === `/api/teams/${TEAM_ID}/members`) return jsonResponse([]);
      if (pathname === `/api/boards/${BOARD_ID}`) return jsonResponse(BASE_BOARD);
      if (pathname === `/api/boards/${BOARD_ID}/tasks`) {
        return jsonResponse([TASK_SUMMARY]);
      }
      if (pathname === `/api/tasks/${TASK_ID}`) return jsonResponse(TASK_DETAIL);
      if (pathname === `/api/tasks/${TASK_ID}/time-entries` && method === 'GET') {
        return jsonResponse(buildTaskTime());
      }
      if (pathname === `/api/tasks/${TASK_ID}/time-entries` && method === 'POST') {
        const body = (await request?.json()) as {
          minutes: number;
          workedOn: string;
          note: string | null;
        };
        const created: TimeEntry = {
          id: 'te-created',
          taskId: TASK_ID,
          user: { id: USER_ANA.id, name: USER_ANA.name, avatarUrl: null },
          minutes: body.minutes,
          workedOn: body.workedOn,
          note: body.note,
          createdAt: '2026-12-10T11:00:00Z',
          updatedAt: '2026-12-10T11:00:00Z',
          version: 0,
        };
        entries = [created, ...entries];
        return jsonResponse(created, 201);
      }
      if (pathname === '/api/time-entries/te-ana' && method === 'PATCH') {
        const body = (await request?.json()) as {
          minutes: number;
          workedOn: string;
          note: string | null;
          version: number;
        };
        sentVersions.push(body.version);
        if (body.version === 1) {
          return jsonResponse({ code: 'time_entry.version_conflict', status: 409 }, 409);
        }
        entries = entries.map((item) =>
          item.id === 'te-ana'
            ? { ...item, minutes: body.minutes, version: item.version + 1 }
            : item,
        );
        return jsonResponse(entries.find((item) => item.id === 'te-ana')!);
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

    const { queryClient } = renderApp([
      `/teams/${TEAM_ID}/boards/${BOARD_ID}?task=${TASK_ID}`,
    ]);

    const dialog = await screen.findByRole('dialog');
    const durationInput = (await within(dialog).findByLabelText(
      'Duração',
    )) as HTMLInputElement;

    // Item 11: Quick-add with invalid text ("90") keeps text intact, shows unit error, sets aria-invalid + aria-describedby
    await user.type(durationInput, '90');
    await user.click(within(dialog).getByRole('button', { name: /^15m/ }));
    expect(durationInput.value).toBe('90');
    expect(durationInput).toHaveAttribute('aria-invalid', 'true');
    const describedById = durationInput.getAttribute('aria-describedby');
    expect(describedById).toBeTruthy();
    expect(document.getElementById(describedById!)?.textContent).toBe(
      'Diga h ou m: 1h 30m ou 90m.',
    );

    // Quick-add clamps sum to 24h (1440m)
    await user.clear(durationInput);
    await user.type(durationInput, '23h 30m');
    await user.click(within(dialog).getByRole('button', { name: /^1h/ }));
    expect(durationInput.value).toBe('24h');

    // Submitting returns focus to empty duration input
    await user.click(within(dialog).getByRole('button', { name: 'Registrar' }));
    await waitFor(() => {
      expect(durationInput.value).toBe('');
      expect(durationInput).toHaveFocus();
    });

    // Item 5: Edit focuses duration input; Escape cancels ONLY edit (drawer stays open) and returns focus to Edit button
    const editBtn = await within(dialog).findByRole('button', {
      name: /^Editar registro de 1h/,
    });
    await user.click(editBtn);
    const editDurationInput = within(dialog).getAllByLabelText(
      'Duração',
    )[1] as HTMLInputElement;
    expect(editDurationInput).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        within(dialog).getByRole('button', { name: /^Editar registro de 1h/ }),
      ).toHaveFocus();
    });

    // Item 1: Re-open edit at version 1, simulate live cache bump to version 2, press Enter -> STILL sends version 1!
    await user.click(
      within(dialog).getByRole('button', { name: /^Editar registro de 1h/ }),
    );
    const editDurationAgain = within(dialog).getAllByLabelText(
      'Duração',
    )[1] as HTMLInputElement;

    act(() => {
      const updatedEntries = entries.map((item) =>
        item.id === 'te-ana' ? { ...item, minutes: 90, version: 2 } : item,
      );
      entries = updatedEntries;
      queryClient.setQueryData(taskTimeQueryKey(TASK_ID), {
        entries: updatedEntries,
        ownMinutes: updatedEntries.reduce((s, e) => s + e.minutes, 0),
        subtaskMinutes: 0,
        totalMinutes: updatedEntries.reduce((s, e) => s + e.minutes, 0),
      });
    });

    await user.clear(editDurationAgain);
    await user.type(editDurationAgain, '2h{Enter}');

    await waitFor(() => {
      expect(sentVersions).toEqual([1]);
    });
    expect(
      await screen.findByText('Outra pessoa salvou antes de você'),
    ).toBeInTheDocument();
    // Dismiss ConflictDialog to keep editing, then simulate remote deletion of entry
    await user.click(
      within(
        screen.getByText('Outra pessoa salvou antes de você').closest('[role="dialog"]')!,
      ).getByRole('button', { name: 'Cancelar' }),
    );

    act(() => {
      entries = entries.filter((item) => item.id !== 'te-ana');
      queryClient.setQueryData(taskTimeQueryKey(TASK_ID), buildTaskTime());
    });

    expect(
      await within(dialog).findByText(
        'Este registro de tempo foi removido por outra pessoa.',
      ),
    ).toBeInTheDocument();
  });
});
