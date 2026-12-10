import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMcpHttpServer } from '../src/http.ts';

const TOKEN = 'odp_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789_-abcd';
const TEAM = '01900000-0000-7000-8000-000000000001';
const BOARD = '01900000-0000-7000-8000-000000000002';
const TODO = '01900000-0000-7000-8000-000000000003';
const DOING = '01900000-0000-7000-8000-000000000004';
const TASK = '01900000-0000-7000-8000-000000000005';
const OTHER = '01900000-0000-7000-8000-000000000006';
const FIRST = '01900000-0000-7000-8000-000000000007';
const USER = '01900000-0000-7000-8000-000000000008';

type Recorded = { method: string; path: string; search: string; authorization: string | null; body: unknown };
type Route = (request: Recorded) => Response | undefined;

const json = (status: number, payload: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const problem = (status: number, code: string, detail: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ status, code, detail, title: 'Error' }), {
    status, headers: { 'Content-Type': 'application/problem+json', ...headers },
  });

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: TASK, number: 7, title: 'Write docs', statusId: TODO, position: 'a5', priority: 'MEDIUM',
    assignee: null, dueDate: null, labels: [], creatorId: USER, createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:00Z', version: 3, parentId: null, parentNumber: null, subtaskCount: 0,
    subtaskDoneCount: 0, commentCount: 0, attachmentCount: 0, boardId: BOARD, description: 'Old',
    creator: { id: USER, name: 'Ana', avatarUrl: null }, parent: null, timeSpentMinutes: 0, ...overrides,
  };
}

const board = {
  id: BOARD, teamId: TEAM, name: 'Roadmap', description: null, createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z', version: 1, labels: [],
  statuses: [
    { id: DOING, name: 'Doing', category: 'IN_PROGRESS', position: 'b0', version: 1 },
    { id: TODO, name: 'To do', category: 'TODO', position: 'a0', version: 1 },
  ],
};

let calls: Recorded[];
let routes: Route[];
let server: Server;
let baseUrl: URL;

const fakeApi: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  const text = request.method === 'GET' ? '' : await request.text();
  const recorded: Recorded = {
    method: request.method,
    path: url.pathname,
    search: url.search,
    authorization: request.headers.get('Authorization'),
    body: text ? JSON.parse(text) : undefined,
  };
  calls.push(recorded);
  for (const route of routes) {
    const response = route(recorded);
    if (response) return response;
  }
  return problem(404, 'resource.not_found', 'Resource not found.');
};

const on = (method: string, path: string, respond: (request: Recorded) => Response): Route =>
  (request) => (request.method === method && request.path === path ? respond(request) : undefined);

async function connect(token: string | null = TOKEN) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', baseUrl), { requestInit: { headers } }));
  return client;
}

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const client = await connect();
  try {
    const result = await client.callTool({ name, arguments: args });
    const [content] = result.content as { type: string; text: string }[];
    return { isError: result.isError === true, value: JSON.parse(content!.text) as Record<string, unknown> };
  } finally {
    await client.close();
  }
}

beforeEach(async () => {
  calls = [];
  routes = [on('GET', `/api/boards/${BOARD}`, () => json(200, board))];
  server = createMcpHttpServer({ apiBaseUrl: 'http://api.test', version: 'test', fetchImpl: fakeApi, log: () => {} });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

describe('HTTP endpoint', () => {
  it('rejects a request without a personal access token with 401 and WWW-Authenticate', async () => {
    for (const authorization of [undefined, 'Bearer not-a-pat', 'Basic dXNlcjpwYXNz']) {
      const response = await fetch(new URL('/mcp', baseUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
          ...(authorization ? { Authorization: authorization } : {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      expect(response.status).toBe(401);
      expect(response.headers.get('WWW-Authenticate')).toMatch(/^Bearer /);
    }
    expect(calls).toHaveLength(0);
  });

  it('answers 405 to GET and DELETE, and 200 on the health check', async () => {
    expect((await fetch(new URL('/mcp', baseUrl))).status).toBe(405);
    expect((await fetch(new URL('/mcp', baseUrl), { method: 'DELETE' })).status).toBe(405);
    expect((await fetch(new URL('/healthz', baseUrl))).status).toBe(200);
  });

  it('lists the tools, flagging the read-only ones', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'create_task', 'get_board', 'get_me', 'get_task', 'list_boards', 'list_teams', 'log_time', 'move_task',
      'search_tasks', 'update_task',
    ]);
    expect(tools.find((tool) => tool.name === 'search_tasks')?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((tool) => tool.name === 'move_task')?.annotations?.readOnlyHint).toBe(false);
  });
});

describe('tools', () => {
  it('forwards the caller token to the API and maps filters to query parameters', async () => {
    routes.push(on('GET', `/api/boards/${BOARD}/tasks`, () => json(200, [task(), task({ id: OTHER }), task({ id: FIRST })])));

    const { isError, value } = await callTool('search_tasks', {
      boardId: BOARD, text: 'docs', assignee: 'me', statusIds: [TODO], priorities: ['HIGH', 'URGENT'], limit: 2,
    });

    expect(isError).toBe(false);
    expect(value).toMatchObject({ total: 3, returned: 2 });
    expect((value.tasks as unknown[])[0]).toMatchObject({ id: TASK, status: { id: TODO, name: 'To do' } });
    const search = calls.find((call) => call.path.endsWith('/tasks'))!;
    const query = new URLSearchParams(search.search);
    expect(query.get('q')).toBe('docs');
    expect(query.get('assignee')).toBe('me');
    expect(query.getAll('status')).toEqual([TODO]);
    expect(query.getAll('priority')).toEqual(['HIGH', 'URGENT']);
    expect(calls.every((call) => call.authorization === `Bearer ${TOKEN}`)).toBe(true);
  });

  it('returns the board statuses in column order with the assignable members', async () => {
    routes.push(on('GET', `/api/teams/${TEAM}/members`, () => json(200, [
      { userId: USER, name: 'Ana', email: 'ana@example.com', avatarUrl: null, role: 'OWNER', joinedAt: '2026-12-01T00:00:00Z' },
    ])));

    const { value } = await callTool('get_board', { boardId: BOARD });

    expect((value.statuses as { name: string }[]).map((status) => status.name)).toEqual(['To do', 'Doing']);
    expect(value.members).toEqual([{ id: USER, name: 'Ana', email: 'ana@example.com', role: 'OWNER' }]);
  });

  it('creates a task with MEDIUM priority by default and never sends hooks', async () => {
    routes.push(on('POST', `/api/boards/${BOARD}/tasks`, (request) => json(201, task({ title: (request.body as { title: string }).title }))));

    const { value } = await callTool('create_task', { boardId: BOARD, title: 'Ship MCP' });

    expect(value).toMatchObject({ title: 'Ship MCP', boardId: BOARD, status: { id: TODO, name: 'To do' } });
    const body = calls.find((call) => call.method === 'POST')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ title: 'Ship MCP', priority: 'MEDIUM' });
    expect(body).not.toHaveProperty('hooks');
  });

  it('updates only the fields sent, using the current version, and null clears a field', async () => {
    routes.push(on('GET', `/api/tasks/${TASK}`, () => json(200, task())));
    routes.push(on('PATCH', `/api/tasks/${TASK}`, () => json(200, task({ title: 'New', dueDate: null, version: 4 }))));

    const { isError, value } = await callTool('update_task', { taskId: TASK, title: 'New', dueDate: null });

    expect(isError).toBe(false);
    expect(value).toMatchObject({ title: 'New', status: { id: TODO, name: 'To do' } });
    expect(calls.find((call) => call.method === 'PATCH')!.body).toEqual({ title: 'New', dueDate: null, version: 3 });
  });

  it('does not retry a version conflict and returns the current task instead', async () => {
    routes.push(on('GET', `/api/tasks/${TASK}`, () => json(200, task({ title: 'Changed by Bia', version: 5 }))));
    routes.push(on('PATCH', `/api/tasks/${TASK}`, () => problem(409, 'task.version_conflict', 'Stale version.')));

    const { isError, value } = await callTool('update_task', { taskId: TASK, priority: 'HIGH', version: 4 });

    expect(isError).toBe(true);
    expect(value.error).toMatchObject({
      code: 'task.version_conflict',
      currentTask: { title: 'Changed by Bia', version: 5, status: { name: 'To do' } },
    });
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1);
  });

  it('refuses an update with no field to change', async () => {
    const { isError } = await callTool('update_task', { taskId: TASK });
    expect(isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('moves a task to the top of a status, before the first other top-level task', async () => {
    routes.push(on('GET', `/api/tasks/${TASK}`, () => json(200, task())));
    routes.push(on('GET', `/api/boards/${BOARD}/tasks`, () => json(200, [
      task({ id: OTHER, statusId: DOING, position: 'c0' }),
      task({ id: TASK, statusId: DOING, position: 'a0' }),
      task({ id: FIRST, statusId: DOING, position: 'b0' }),
    ])));
    routes.push(on('POST', `/api/tasks/${TASK}/move`, () => json(200, task({ statusId: DOING }))));

    const { value } = await callTool('move_task', { taskId: TASK, statusId: DOING, position: 'top' });

    expect(value).toMatchObject({ status: { id: DOING, name: 'Doing' } });
    expect(calls.find((call) => call.path.endsWith('/move'))!.body).toEqual({ statusId: DOING, beforeTaskId: FIRST });
  });

  it('appends to the bottom without neighbors by default', async () => {
    routes.push(on('POST', `/api/tasks/${TASK}/move`, () => json(200, task({ statusId: DOING }))));

    await callTool('move_task', { taskId: TASK, statusId: DOING });

    expect(calls.filter((call) => call.method !== 'GET').map((call) => call.path)).toEqual([`/api/tasks/${TASK}/move`]);
    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({ statusId: DOING });
  });

  it('logs time as the connected user and returns the new total', async () => {
    const entry = { id: OTHER, taskId: TASK, user: { id: USER, name: 'Ana', avatarUrl: null }, minutes: 90,
      workedOn: '2026-12-10', note: 'Review', createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z', version: 0 };
    routes.push(
      on('POST', `/api/tasks/${TASK}/time-entries`, () => json(201, entry)),
      on('GET', `/api/tasks/${TASK}/time-entries`, () =>
        json(200, { entries: [entry], ownMinutes: 90, subtaskMinutes: 30, totalMinutes: 120 })),
    );
    const { isError, value } = await callTool('log_time', { taskId: TASK, minutes: 90, workedOn: '2026-12-10', note: 'Review' });
    expect(isError).toBe(false);
    expect(calls[0]?.body).toEqual({ minutes: 90, workedOn: '2026-12-10', note: 'Review' });
    expect(value).toEqual({
      entry: { id: OTHER, taskId: TASK, minutes: 90, workedOn: '2026-12-10', note: 'Review' },
      taskTotalMinutes: 120,
    });
  });

  it('still reports the logged time when reading the total fails', async () => {
    routes.push(
      on('POST', `/api/tasks/${TASK}/time-entries`, () =>
        json(201, { id: OTHER, taskId: TASK, minutes: 30, workedOn: '2026-12-10', note: null })),
      on('GET', `/api/tasks/${TASK}/time-entries`, () => problem(429, 'rate_limited', 'Slow down.')),
    );
    const { isError, value } = await callTool('log_time', { taskId: TASK, minutes: 30, workedOn: '2026-12-10' });
    expect(isError).toBe(false);
    expect(value.taskTotalMinutes).toBeNull();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('rejects an invalid duration without calling the API', async () => {
    const client = await connect();
    const result = await client.callTool({ name: 'log_time', arguments: { taskId: TASK, minutes: 0, workedOn: '2026-12-10' } });
    await client.close();
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('reports a revoked token and rate limiting as tool errors', async () => {
    routes.unshift(on('GET', '/api/teams', () => problem(401, 'auth.invalid_token', 'Invalid token.')));
    expect(await callTool('list_teams')).toEqual({
      isError: true,
      value: { error: { status: 401, code: 'auth.invalid_token', message: 'Invalid token.' } },
    });

    routes.unshift(on('GET', '/api/me', () => problem(429, 'auth.rate_limited', 'Slow down.', { 'Retry-After': '12' })));
    const limited = await callTool('get_me');
    expect(limited.value.error).toMatchObject({ code: 'auth.rate_limited', retryAfterSeconds: 12 });
  });
});
