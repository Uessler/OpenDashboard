import { resolveSameOriginBaseUrl } from '@/shared/api/client';

export function resolveMcpUrl(origin?: string): string {
  const base = (origin ?? resolveSameOriginBaseUrl()).replace(/\/+$/, '');
  return `${base}/mcp`;
}

export function buildClaudeCodeCommand(mcpUrl: string, token: string): string {
  return `claude mcp add --transport http opendashboard ${mcpUrl} --header "Authorization: Bearer ${token}"`;
}

export function buildMcpJsonConfig(mcpUrl: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        opendashboard: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2,
  );
}
