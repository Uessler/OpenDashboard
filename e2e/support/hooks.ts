import type { APIResponse, Page } from '@playwright/test';
import { apiWrite, expectJson } from './api';
import type { TaskSummaryV3 } from './details';

// Tipos do contrato da Fase 4 (docs/03-plano-de-implementacao.md, "Fase 4: contrato e regras").

export type HookTrigger = 'STATUS_CHANGED_TO' | 'ANY_CHANGE';

export interface HookInput {
  trigger: HookTrigger;
  targetStatusId?: string | null;
  recipientIds: string[];
  channel?: 'EMAIL';
}

export interface HookRecipient {
  userId: string;
  name: string;
  avatarUrl: string | null;
  isMember: boolean;
}

export interface Hook {
  id: string;
  taskId: string;
  trigger: HookTrigger;
  targetStatusId: string | null;
  channel: 'EMAIL';
  active: boolean;
  recipients: HookRecipient[];
  version: number;
  createdAt: string;
}

/** URL do front usada nos links dos e-mails (APP_BASE_URL do backend). */
export const APP_BASE_URL = process.env.E2E_APP_BASE_URL ?? 'http://localhost:5173';

export async function me(page: Page): Promise<{ id: string; name: string; email: string; locale: string }> {
  return expectJson(await page.request.get('/api/me'), 200);
}

export async function setLocale(page: Page, locale: 'pt-BR' | 'en'): Promise<void> {
  await expectJson(await apiWrite(page, 'PATCH', '/api/me', { locale }), 200);
}

export function createTaskWithHooks(
  page: Page,
  boardId: string,
  body: { title: string; statusId?: string; priority?: string; hooks?: HookInput[] },
): Promise<APIResponse> {
  return apiWrite(page, 'POST', `/api/boards/${boardId}/tasks`, body);
}

export async function createTaskWithHooksOk(
  page: Page,
  boardId: string,
  body: { title: string; statusId?: string; priority?: string; hooks?: HookInput[] },
): Promise<TaskSummaryV3 & { version: number; creatorId: string }> {
  return expectJson(await createTaskWithHooks(page, boardId, body), 201);
}

export async function listHooksApi(page: Page, taskId: string): Promise<Hook[]> {
  return expectJson<Hook[]>(await page.request.get(`/api/tasks/${taskId}/hooks`), 200);
}

export async function addHookApi(page: Page, taskId: string, input: HookInput): Promise<Hook> {
  return expectJson<Hook>(await apiWrite(page, 'POST', `/api/tasks/${taskId}/hooks`, input), 201);
}

export async function patchHookApi(
  page: Page,
  hook: Pick<Hook, 'id' | 'version'>,
  body: Partial<{ trigger: HookTrigger; targetStatusId: string | null; recipientIds: string[]; active: boolean }>,
): Promise<Hook> {
  return expectJson<Hook>(await apiWrite(page, 'PATCH', `/api/hooks/${hook.id}`, { ...body, version: hook.version }), 200);
}

/** Parte do assunto que identifica os e-mails de uma tarefa: "#<número> <título>". */
export function subjectKey(task: { number: number; title: string }): string {
  return `#${task.number} ${task.title}`;
}

export function taskLink(teamId: string, boardId: string, taskId: string): string {
  return `${APP_BASE_URL}/teams/${teamId}/boards/${boardId}?task=${taskId}`;
}

// Rótulos da interface (pt-BR e en), num lugar só.
export const HOOK_RX = {
  section: /^(notificações|notifications)$/i,
  addHook: /^(adicionar notificação|adicionar hook|nova notificação|add notification|add hook|new notification)$/i,
  trigger: /^(gatilho|quando|trigger|when)$/i,
  triggerStatus: /^(movida para o status…?|movida para o status\.\.\.|moved to status…?|moved to status\.\.\.)$/i,
  triggerAny: /^(qualquer mudança|any change)$/i,
  targetStatus: /^(status de destino|status-alvo|target status|destination status)$/i,
  recipients: /^(destinatários|recipients)$/i,
  notMember: /(não está mais na equipe|no longer (in|on) the team)/i,
};
