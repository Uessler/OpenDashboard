import { expect, type APIResponse, type Page } from '@playwright/test';
import { csrfToken } from './auth';

/**
 * Chamadas à API usando os cookies do contexto da página (mesma sessão do
 * navegador). Requisições que alteram dados levam o X-XSRF-TOKEN; se o backend
 * tiver rotacionado o token (login/logout), csrfToken() busca um novo.
 */
export async function apiWrite(
  page: Page,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  data?: unknown,
): Promise<APIResponse> {
  const token = await csrfToken(page.request, page.context());
  return page.request.fetch(url, {
    method,
    data,
    headers: { 'X-XSRF-TOKEN': token },
  });
}

export async function expectJson<T>(response: APIResponse, status: number): Promise<T> {
  expect(response.status(), `${response.url()} → ${response.status()} ${await response.text()}`).toBe(status);
  return (await response.json()) as T;
}

/** Confere o formato de erro do contrato: ApiProblem com `code` estável. */
export async function expectProblem(response: APIResponse, status: number, code?: string): Promise<void> {
  expect(response.status(), `${response.url()} → ${await response.text()}`).toBe(status);
  expect(response.headers()['content-type']).toContain('application/problem+json');
  if (code) {
    const body = (await response.json()) as { code?: string };
    expect(body.code).toBe(code);
  }
}

export interface Team {
  id: string;
  name: string;
  myRole: 'OWNER' | 'ADMIN' | 'MEMBER';
  memberCount: number;
  createdAt: string;
}

export function teamIdFromUrl(url: string): string {
  const match = /\/teams\/([0-9a-f-]{36})/i.exec(url);
  expect(match, `URL sem id de equipe: ${url}`).not.toBeNull();
  return match![1]!;
}
