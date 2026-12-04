import { type APIResponse, type Locator, type Page } from '@playwright/test';
import { apiWrite, expectJson } from './api';
import { csrfToken } from './auth';
import type { Priority, TaskSummary } from './boards';

// Tipos do contrato da Fase 3 (docs/03-plano-de-implementacao.md, "Fase 3: contrato e regras").

export interface TaskUser {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface TaskCounters {
  parentId: string | null;
  parentNumber: number | null;
  subtaskCount: number;
  subtaskDoneCount: number;
  commentCount: number;
  attachmentCount: number;
}

export type TaskSummaryV3 = TaskSummary & TaskCounters;

export interface TaskDetail extends TaskSummaryV3 {
  boardId: string;
  description: string | null;
  parent: { id: string; number: number; title: string } | null;
}

export interface Comment {
  id: string;
  taskId: string;
  author: TaskUser;
  body: string;
  createdAt: string;
  editedAt: string | null;
  version: number;
}

export interface Attachment {
  id: string;
  taskId: string;
  fileName: string;
  size: number;
  contentType: string;
  uploader: TaskUser;
  createdAt: string;
}

export type HistoryField =
  | 'created'
  | 'title'
  | 'description'
  | 'priority'
  | 'dueDate'
  | 'status'
  | 'assignee'
  | 'labels'
  | 'attachment';

export interface HistoryEntry {
  id: string;
  actor: TaskUser;
  at: string;
  field: HistoryField;
  oldValue: unknown;
  newValue: unknown;
}

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

// ---------- API ----------

export async function createSubtaskApi(
  page: Page,
  boardId: string,
  parentId: string,
  body: { title: string; statusId?: string; priority?: Priority },
): Promise<TaskSummaryV3> {
  return expectJson<TaskSummaryV3>(
    await apiWrite(page, 'POST', `/api/boards/${boardId}/tasks`, { ...body, parentId }),
    201,
  );
}

export async function getTaskApi(page: Page, taskId: string): Promise<TaskDetail> {
  return expectJson<TaskDetail>(await page.request.get(`/api/tasks/${taskId}`), 200);
}

export async function listSubtasksApi(page: Page, taskId: string): Promise<TaskSummaryV3[]> {
  return expectJson<TaskSummaryV3[]>(await page.request.get(`/api/tasks/${taskId}/subtasks`), 200);
}

export async function addCommentApi(page: Page, taskId: string, body: string): Promise<Comment> {
  return expectJson<Comment>(await apiWrite(page, 'POST', `/api/tasks/${taskId}/comments`, { body }), 201);
}

export async function listCommentsApi(page: Page, taskId: string): Promise<Comment[]> {
  return expectJson<Comment[]>(await page.request.get(`/api/tasks/${taskId}/comments`), 200);
}

export async function listAttachmentsApi(page: Page, taskId: string): Promise<Attachment[]> {
  return expectJson<Attachment[]>(await page.request.get(`/api/tasks/${taskId}/attachments`), 200);
}

export async function historyApi(page: Page, taskId: string): Promise<HistoryEntry[]> {
  return expectJson<HistoryEntry[]>(await page.request.get(`/api/tasks/${taskId}/history`), 200);
}

/** Upload multipart (campo `file`) direto na API, sem passar pelo front. */
export async function uploadApi(
  page: Page,
  taskId: string,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<APIResponse> {
  const token = await csrfToken(page.request, page.context());
  return page.request.post(`/api/tasks/${taskId}/attachments`, {
    multipart: { file },
    headers: { 'X-XSRF-TOKEN': token },
    timeout: 120_000,
  });
}

export async function uploadOkApi(
  page: Page,
  taskId: string,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<Attachment> {
  return expectJson<Attachment>(await uploadApi(page, taskId, file), 201);
}

export function textFile(name: string, content: string, mimeType = 'text/plain') {
  return { name, mimeType, buffer: Buffer.from(content, 'utf8') };
}

// ---------- Interface ----------
// Nomes acessíveis em pt-BR e en, concentrados aqui para ajustar num lugar só.
export const RX = {
  commentsTab: /^(comentários|comments)( \(\d+\))?$/i,
  historyTab: /^(histórico|history)$/i,
  commentInput: /^(novo comentário|escreva um comentário|escrever comentário|adicionar comentário|comentário|new comment|write a comment|add a comment|comment)$/i,
  commentSubmit: /^(comentar|enviar|publicar|adicionar comentário|comment|send|post|add comment)$/i,
  editComment: /^(editar|edit)( comentário| comment)?$/i,
  deleteComment: /^(apagar|excluir|delete)( comentário| comment)?$/i,
  editCommentInput: /^(editar texto do comentário|edit comment text)$/i,
  saveComment: /^(salvar|save)$/i,
  edited: /\((editado|edited)\)/i,
  chooseFile: /^(escolher arquivos?|selecionar arquivos?|enviar arquivos?|anexar|choose files?|select files?|upload( files?)?|attach)$/i,
  removeAttachment: /^(remover|excluir|apagar|remove|delete)( anexo| attachment)?/i,
  subtaskInput: /^(título da nova subtarefa|new subtask title)$/i,
  backToParent: /^(voltar para a tarefa pai|back to parent task) /i,
};

/** Painel da tarefa: o `dialog` que tem as abas de atividade (diálogos de confirmação não têm). */
export function taskPanel(page: Page): Locator {
  return page.getByRole('dialog').filter({ has: page.getByRole('tab', { name: RX.historyTab }) });
}

/** Item de comentário: o primeiro ancestral `article`/`listitem` que contém o texto. */
export function commentItem(panel: Locator, body: string): Locator {
  return panel.getByRole('article').or(panel.getByRole('listitem')).filter({ hasText: body });
}

/** Linha de anexo na lista do painel. */
export function attachmentItem(panel: Locator, fileName: string): Locator {
  return panel.getByRole('listitem').filter({ hasText: fileName });
}

export async function openCommentsTab(panel: Locator): Promise<void> {
  const tab = panel.getByRole('tab', { name: RX.commentsTab });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
}

export async function openHistoryTab(panel: Locator): Promise<void> {
  await panel.getByRole('tab', { name: RX.historyTab }).click();
}

/** Espera a resposta de uma chamada da API que bate com método e sufixo da URL. */
export function waitForApi(page: Page, method: string, urlSuffix: RegExp) {
  return page.waitForResponse((r) => r.request().method() === method && urlSuffix.test(new URL(r.url()).pathname));
}
