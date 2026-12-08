import { readFileSync } from 'node:fs';
import { createMcpHttpServer } from './http.ts';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
const port = Number.parseInt(process.env.PORT ?? '3100', 10);
const apiBaseUrl = (process.env.API_BASE_URL ?? 'http://localhost:8080').replace(/\/+$/, '');

const server = createMcpHttpServer({ apiBaseUrl, version });
server.listen(port, () => {
  console.log(JSON.stringify({ message: 'OpenDashboard MCP listening', port, apiBaseUrl }));
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  });
}
