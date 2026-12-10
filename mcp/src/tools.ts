import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ApiError, unwrap, type Api, type Schemas } from './api/client.ts';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
const DEFAULT_SEARCH_LIMIT = 50;
const MAX_SEARCH_LIMIT = 200;
const RECENT_COMMENTS = 20;

const id = (what: string) => z.uuid().describe(`${what} id (UUID)`);
const isoDate = z.iso.date();

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

/** Registers every OpenDashboard tool on a server bound to one caller's API client. */
export function registerTools(server: McpServer, api: Api): void {
  server.registerTool('get_me', {
    title: 'Current user',
    description: 'Returns the OpenDashboard user this connection acts as (id, name, email).',
    annotations: READ_ONLY,
  }, () => run(async () => {
    const me = await unwrap(api.GET('/api/me'));
    return { id: me.id, name: me.name, email: me.email };
  }));

  server.registerTool('list_teams', {
    title: 'List teams',
    description: 'Lists the teams the user belongs to, with the user\'s role in each. Start here to find board ids.',
    annotations: READ_ONLY,
  }, () => run(async () => {
    const teams = await unwrap(api.GET('/api/teams'));
    return teams.map((team) => ({ id: team.id, name: team.name, myRole: team.myRole, memberCount: team.memberCount }));
  }));

  server.registerTool('list_boards', {
    title: 'List boards',
    description: 'Lists the boards of a team.',
    inputSchema: { teamId: id('Team') },
    annotations: READ_ONLY,
  }, ({ teamId }) => run(async () => {
    const boards = await unwrap(api.GET('/api/teams/{teamId}/boards', { params: { path: { teamId } } }));
    return boards.map((board) => ({ id: board.id, name: board.name, taskCount: board.taskCount, updatedAt: board.updatedAt }));
  }));

  server.registerTool('get_board', {
    title: 'Get board',
    description: 'Returns a board with its statuses (columns, in order), labels and the team members who can be assigned. '
      + 'Use it to resolve status, label and assignee ids before creating, editing or moving tasks.',
    inputSchema: { boardId: id('Board') },
    annotations: READ_ONLY,
  }, ({ boardId }) => run(async () => {
    const board = await unwrap(api.GET('/api/boards/{boardId}', { params: { path: { boardId } } }));
    const members = await unwrap(api.GET('/api/teams/{id}/members', { params: { path: { id: board.teamId } } }));
    return {
      id: board.id,
      name: board.name,
      description: board.description,
      teamId: board.teamId,
      statuses: orderedStatuses(board).map((status) => ({ id: status.id, name: status.name, category: status.category })),
      labels: board.labels.map((label) => ({ id: label.id, name: label.name, color: label.color })),
      members: members.map((member) => ({ id: member.userId, name: member.name, email: member.email, role: member.role })),
    };
  }));

  server.registerTool('search_tasks', {
    title: 'Search tasks',
    description: 'Searches the tasks of a board. Filters are combined with AND; several values inside one filter are combined with OR.',
    inputSchema: {
      boardId: id('Board'),
      text: z.string().min(1).optional().describe('Text to look for in the title or description'),
      statusIds: z.array(z.uuid()).optional().describe('Only tasks in these statuses'),
      assignee: z.string().optional().describe('"me", "none" or a user id'),
      priorities: z.array(z.enum(PRIORITIES)).optional(),
      labelIds: z.array(z.uuid()).optional(),
      dueBy: isoDate.optional().describe('Only tasks due on or before this date (YYYY-MM-DD)'),
      limit: z.number().int().min(1).max(MAX_SEARCH_LIMIT).optional()
        .describe(`Maximum number of tasks to return (default ${DEFAULT_SEARCH_LIMIT})`),
    },
    annotations: READ_ONLY,
  }, (input) => run(async () => {
    const [board, tasks] = await Promise.all([
      unwrap(api.GET('/api/boards/{boardId}', { params: { path: { boardId: input.boardId } } })),
      unwrap(api.GET('/api/boards/{boardId}/tasks', {
        params: {
          path: { boardId: input.boardId },
          query: {
            q: input.text,
            status: input.statusIds,
            assignee: input.assignee,
            priority: input.priorities,
            label: input.labelIds,
            dueBy: input.dueBy,
          },
        },
      })),
    ]);
    const statusNames = statusNameIndex(board);
    const limit = input.limit ?? DEFAULT_SEARCH_LIMIT;
    return {
      total: tasks.length,
      returned: Math.min(limit, tasks.length),
      tasks: tasks.slice(0, limit).map((task) => summarize(task, statusNames)),
    };
  }));

  server.registerTool('get_task', {
    title: 'Get task',
    description: `Returns a task with its description, time spent (including subtasks), subtasks and the latest ${RECENT_COMMENTS} comments.`,
    inputSchema: { taskId: id('Task') },
    annotations: READ_ONLY,
  }, ({ taskId }) => run(async () => {
    const path = { params: { path: { taskId } } };
    const [task, subtasks, comments] = await Promise.all([
      unwrap(api.GET('/api/tasks/{taskId}', path)),
      unwrap(api.GET('/api/tasks/{taskId}/subtasks', path)),
      unwrap(api.GET('/api/tasks/{taskId}/comments', path)),
    ]);
    const board = await unwrap(api.GET('/api/boards/{boardId}', { params: { path: { boardId: task.boardId } } }));
    const statusNames = statusNameIndex(board);
    return {
      ...detail(task, statusNames),
      subtasks: subtasks.map((subtask) => summarize(subtask, statusNames)),
      comments: comments.slice(-RECENT_COMMENTS).map((comment) => ({
        id: comment.id,
        author: comment.author.name,
        body: comment.body,
        createdAt: comment.createdAt,
      })),
      totalComments: comments.length,
    };
  }));

  server.registerTool('create_task', {
    title: 'Create task',
    description: 'Creates a task on a board. Without statusId it goes to the first status. Use get_board to find status, label and member ids.',
    inputSchema: {
      boardId: id('Board'),
      title: z.string().trim().min(1).max(200),
      description: z.string().optional().describe('Markdown'),
      statusId: z.uuid().optional(),
      priority: z.enum(PRIORITIES).optional().describe('Defaults to MEDIUM'),
      assigneeId: z.uuid().optional().describe('A member of the board\'s team'),
      dueDate: isoDate.optional().describe('YYYY-MM-DD'),
      labelIds: z.array(z.uuid()).optional(),
      parentId: z.uuid().optional().describe('Creates a subtask of this top-level task'),
    },
    annotations: { ...WRITE, idempotentHint: false },
  }, (input) => run(async () => {
    const task = await unwrap(api.POST('/api/boards/{boardId}/tasks', {
      params: { path: { boardId: input.boardId } },
      body: {
        title: input.title,
        description: input.description,
        statusId: input.statusId,
        priority: input.priority ?? 'MEDIUM',
        assigneeId: input.assigneeId,
        dueDate: input.dueDate,
        labelIds: input.labelIds,
        parentId: input.parentId,
      },
    }));
    return detail(task, await statusNamesOf(api, task.boardId));
  }));

  server.registerTool('update_task', {
    title: 'Update task',
    description: 'Changes fields of a task. Only the fields you send change; null clears description, assigneeId or dueDate; '
      + 'labelIds replaces the whole set. If someone else changed the task meanwhile, nothing is saved and the current task is '
      + 'returned so you can decide again. To change the status, use move_task.',
    inputSchema: {
      taskId: id('Task'),
      title: z.string().trim().min(1).max(200).optional(),
      description: z.string().nullable().optional().describe('Markdown; null clears it'),
      priority: z.enum(PRIORITIES).optional(),
      assigneeId: z.uuid().nullable().optional().describe('null unassigns'),
      dueDate: isoDate.nullable().optional().describe('YYYY-MM-DD; null clears it'),
      labelIds: z.array(z.uuid()).optional().describe('Replaces all labels'),
      version: z.number().int().optional()
        .describe('The version you read. Omit it to edit the latest version.'),
    },
    annotations: { ...WRITE, idempotentHint: true },
  }, ({ taskId, version, ...fields }) => run(async () => {
    const changes = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    if (Object.keys(changes).length === 0) {
      return failure('Nothing to change: send at least one field besides taskId.');
    }
    const path = { params: { path: { taskId } } };
    const expected = version ?? (await unwrap(api.GET('/api/tasks/{taskId}', path))).version;
    try {
      const task = await unwrap(api.PATCH('/api/tasks/{taskId}', {
        ...path,
        body: { ...changes, version: expected } as Schemas['TaskPatchRequest'],
      }));
      return detail(task, await statusNamesOf(api, task.boardId));
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const current = await unwrap(api.GET('/api/tasks/{taskId}', path));
        return failure('Someone else changed this task first, so nothing was saved. '
          + 'Review the current values and call update_task again if the change still makes sense.', {
          code: error.code,
          currentTask: detail(current, await statusNamesOf(api, current.boardId)),
        });
      }
      throw error;
    }
  }));

  server.registerTool('move_task', {
    title: 'Move task',
    description: 'Moves a task to a status (column), at the top or the bottom of it.',
    inputSchema: {
      taskId: id('Task'),
      statusId: id('Destination status'),
      position: z.enum(['top', 'bottom']).optional().describe('Defaults to bottom'),
    },
    annotations: { ...WRITE, idempotentHint: true },
  }, ({ taskId, statusId, position }) => run(async () => {
    let beforeTaskId: string | undefined;
    if (position === 'top') {
      const task = await unwrap(api.GET('/api/tasks/{taskId}', { params: { path: { taskId } } }));
      const inStatus = await unwrap(api.GET('/api/boards/{boardId}/tasks', {
        params: { path: { boardId: task.boardId }, query: { status: [statusId] } },
      }));
      beforeTaskId = inStatus
        .filter((other) => other.id !== taskId && other.statusId === statusId && other.parentId === null)
        .sort(byPosition)[0]?.id;
    }
    const moved = await unwrap(api.POST('/api/tasks/{taskId}/move', {
      params: { path: { taskId } },
      body: { statusId, beforeTaskId },
    }));
    return detail(moved, await statusNamesOf(api, moved.boardId));
  }));

  server.registerTool('log_time', {
    title: 'Log time',
    description: 'Records time the user spent on a task. Each call adds a new entry, so do not repeat it to "fix" a value: '
      + 'entries can only be edited or deleted in OpenDashboard. Returns the entry and the task\'s new total.',
    inputSchema: {
      taskId: id('Task'),
      minutes: z.number().int().min(1).max(1440).describe('Minutes spent, e.g. 90 for 1h30'),
      workedOn: isoDate.describe('Day the work was done (YYYY-MM-DD), in the user\'s time zone'),
      note: z.string().trim().max(500).optional().describe('What was done'),
    },
    annotations: { ...WRITE, idempotentHint: false },
  }, ({ taskId, minutes, workedOn, note }) => run(async () => {
    const path = { params: { path: { taskId } } };
    const entry = await unwrap(api.POST('/api/tasks/{taskId}/time-entries', {
      ...path,
      body: { minutes, workedOn, note },
    }));
    // The entry is already saved: a failure reading the total must not look like a failure to log it.
    const total = await unwrap(api.GET('/api/tasks/{taskId}/time-entries', path)).catch(() => null);
    return {
      entry: { id: entry.id, taskId: entry.taskId, minutes: entry.minutes, workedOn: entry.workedOn, note: entry.note },
      taskTotalMinutes: total?.totalMinutes ?? null,
    };
  }));
}

type Failure = { readonly failure: true; readonly message: string; readonly extra?: Record<string, unknown> };

function failure(message: string, extra?: Record<string, unknown>): Failure {
  return { failure: true, message, extra };
}

/** Runs a tool body and turns its value, or any API error, into an MCP tool result. */
export async function run(body: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const value = await body();
    if (isFailure(value)) {
      return errorResult({ error: { message: value.message, ...value.extra } });
    }
    return { content: [{ type: 'text', text: JSON.stringify(value) }] };
  } catch (error) {
    if (error instanceof ApiError) {
      return errorResult({
        error: {
          status: error.status,
          code: error.code,
          message: error.message,
          ...(error.retryAfterSeconds === null ? {} : { retryAfterSeconds: error.retryAfterSeconds }),
          ...(error.fieldErrors === undefined ? {} : { fieldErrors: error.fieldErrors }),
        },
      });
    }
    throw error;
  }
}

function isFailure(value: unknown): value is Failure {
  return typeof value === 'object' && value !== null && (value as Partial<Failure>).failure === true;
}

function errorResult(payload: unknown): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(payload) }] };
}

function byPosition(a: { position: string }, b: { position: string }): number {
  // Fractional indexes compare by code unit, not by locale.
  return a.position < b.position ? -1 : a.position > b.position ? 1 : 0;
}

function orderedStatuses(board: Schemas['Board']): Schemas['Status'][] {
  return [...board.statuses].sort(byPosition);
}

/** Status names for a task's board, so results say "Done" and not only a status id. */
async function statusNamesOf(api: Api, boardId: string): Promise<Map<string, string>> {
  return statusNameIndex(await unwrap(api.GET('/api/boards/{boardId}', { params: { path: { boardId } } })));
}

function statusNameIndex(board: Schemas['Board']): Map<string, string> {
  return new Map(board.statuses.map((status) => [status.id, status.name]));
}

function summarize(task: Schemas['TaskSummary'] | Schemas['Task'], statusNames?: Map<string, string>) {
  return {
    id: task.id,
    number: task.number,
    title: task.title,
    status: { id: task.statusId, name: statusNames?.get(task.statusId) ?? null },
    priority: task.priority,
    assignee: task.assignee && { id: task.assignee.id, name: task.assignee.name },
    dueDate: task.dueDate,
    labels: task.labels.map((label) => ({ id: label.id, name: label.name })),
    parentId: task.parentId,
    subtasks: { done: task.subtaskDoneCount, total: task.subtaskCount },
    commentCount: task.commentCount,
    updatedAt: task.updatedAt,
    version: task.version,
  };
}

function detail(task: Schemas['Task'], statusNames?: Map<string, string>) {
  return {
    ...summarize(task, statusNames),
    boardId: task.boardId,
    description: task.description,
    timeSpentMinutes: task.timeSpentMinutes,
    creator: { id: task.creator.id, name: task.creator.name },
    createdAt: task.createdAt,
  };
}
