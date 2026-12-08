import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createApi } from './api/client.ts';
import { registerTools } from './tools.ts';

export const MCP_PATH = '/mcp';
const MAX_BODY_BYTES = 1024 * 1024;
const TOKEN_PATTERN = /^Bearer (odp_[A-Za-z0-9_-]{20,200})$/;

export type ServerOptions = {
  apiBaseUrl: string;
  version: string;
  fetchImpl?: typeof fetch;
  log?: (entry: Record<string, unknown>) => void;
};

/**
 * The OpenDashboard MCP endpoint (Streamable HTTP, stateless, JSON responses).
 * Every POST builds a fresh MCP server bound to the caller's token; nothing is shared or stored between requests.
 */
export function createMcpHttpServer(options: ServerOptions): Server {
  const log = options.log ?? ((entry) => console.log(JSON.stringify(entry)));

  return createServer((request, response) => {
    const startedAt = Date.now();
    response.on('finish', () => log({
      method: request.method,
      path: pathOf(request),
      status: response.statusCode,
      durationMs: Date.now() - startedAt,
    }));
    handle(request, response, options).catch((error: unknown) => {
      log({ level: 'error', message: error instanceof Error ? error.message : String(error) });
      if (!response.headersSent) {
        sendJson(response, 500, jsonRpcError(-32603, 'Internal error'));
      } else {
        response.end();
      }
    });
  });
}

async function handle(request: IncomingMessage, response: ServerResponse, options: ServerOptions): Promise<void> {
  const path = pathOf(request);

  if (path === '/healthz' && (request.method === 'GET' || request.method === 'HEAD')) {
    sendJson(response, 200, { status: 'ok' });
    return;
  }
  if (path !== MCP_PATH) {
    sendJson(response, 404, { error: 'not_found' });
    return;
  }
  if (request.method !== 'POST') {
    // Stateless server: no standalone SSE stream (GET) and no session to end (DELETE).
    response.setHeader('Allow', 'POST');
    sendJson(response, 405, jsonRpcError(-32000, 'Method not allowed.'));
    return;
  }

  const token = bearerToken(request);
  if (token === null) {
    response.setHeader('WWW-Authenticate',
      'Bearer realm="OpenDashboard", error="invalid_token", error_description="Send Authorization: Bearer odp_..."');
    sendJson(response, 401, jsonRpcError(-32001,
      'Authentication required: create a personal access token in OpenDashboard and send it as "Authorization: Bearer <token>".'));
    return;
  }

  const body = await readJsonBody(request);
  if (body.kind === 'too_large') {
    sendJson(response, 413, jsonRpcError(-32600, 'Request body too large.'));
    return;
  }
  if (body.kind === 'invalid') {
    sendJson(response, 400, jsonRpcError(-32700, 'Parse error: the body must be JSON.'));
    return;
  }

  const server = new McpServer({ name: 'opendashboard', title: 'OpenDashboard', version: options.version }, {
    instructions: 'OpenDashboard is a task manager with teams, boards, statuses (columns) and tasks. '
      + 'Typical flow: list_teams -> list_boards -> get_board (status, label and member ids) -> search_tasks / get_task -> '
      + 'create_task, update_task or move_task. Everything you do is recorded as done by the connected user.',
  });
  registerTools(server, createApi(options.apiBaseUrl, token, options.fetchImpl));
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  response.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(request, response, body.value);
}

function bearerToken(request: IncomingMessage): string | null {
  const header = request.headers.authorization;
  if (typeof header !== 'string') {
    return null;
  }
  return TOKEN_PATTERN.exec(header.trim())?.[1] ?? null;
}

type Body = { kind: 'ok'; value: unknown } | { kind: 'invalid' } | { kind: 'too_large' };

async function readJsonBody(request: IncomingMessage): Promise<Body> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      return { kind: 'too_large' };
    }
    chunks.push(buffer);
  }
  try {
    return { kind: 'ok', value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { kind: 'invalid' };
  }
}

function pathOf(request: IncomingMessage): string {
  // Only the path is used and logged: query strings and headers (the token) never are.
  return new URL(request.url ?? '/', 'http://localhost').pathname;
}

function jsonRpcError(code: number, message: string) {
  return { jsonrpc: '2.0', error: { code, message }, id: null };
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(payload));
}
