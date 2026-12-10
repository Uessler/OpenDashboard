import { type Locator, type Page } from '@playwright/test';
import { apiWrite, expectJson } from './api';
import type { TaskSummary } from './boards';

// Fase 10: Início e quadro (docs/03-plano-de-implementacao.md, "Fase 10: contrato e regras").

export interface TeamHome {
  myTasks: { count: number; tasks: { taskId: string; taskTitle: string; started: boolean; finishStatusId: string | null }[] };
  unassignedTasks: { count: number; tasks: { taskTitle: string }[] };
  boards: { boardId: string; name: string; notStarted: number; inProgress: number; finished: number }[];
  activity: { kind: 'HISTORY' | 'COMMENT'; field: string | null; taskTitle: string }[];
}

export async function homeApi(page: Page, teamId: string): Promise<TeamHome> {
  return expectJson<TeamHome>(await page.request.get(`/api/teams/${teamId}/home`), 200);
}

/** Cria a tarefa já com responsável. */
export async function createAssignedTaskApi(
  page: Page,
  boardId: string,
  assigneeId: string,
  body: { title: string; statusId?: string; dueDate?: string },
): Promise<TaskSummary> {
  return expectJson<TaskSummary>(await apiWrite(page, 'POST', `/api/boards/${boardId}/tasks`, { ...body, assigneeId }), 201);
}

/** Soma dias a uma data YYYY-MM-DD. */
export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

// ---------- Interface ----------
// Nomes acessíveis em pt-BR e en, concentrados aqui para ajustar num lugar só.
export const HOME_RX = {
  myTasks: /^(minhas tarefas|my tasks)$/i,
  boards: /^(quadros|boards)$/i,
  activity: /^(atividade|activity)$/i,
  undo: /^(desfazer|undo)$/i,
  newTask: /^(nova tarefa|new task)$/i,
  createTask: /^(criar tarefa|create task)$/i,
  taskTitle: /^(título|title)$/i,
};

/** Cartão do Início, pelo título. */
export function homeCard(page: Page, title: RegExp): Locator {
  return page
    .getByRole('main')
    .getByRole('heading', { name: title, level: 3 })
    .first()
    .locator('xpath=ancestor::div[contains(@class,"rounded-xl")][1]');
}

export function completeButton(scope: Page | Locator, title: string): Locator {
  return scope.getByRole('button', { name: new RegExp(`^(finalizar|finish) #\\d+ ${title}$`, 'i') });
}

/** Os grupos de "Minhas tarefas" na ordem da tela: [nome, títulos]. */
export async function myTaskGroups(card: Locator): Promise<[string, string[]][]> {
  return card.evaluate((root) =>
    [...root.querySelectorAll('h3')]
      .filter((h) => h.nextElementSibling?.tagName === 'UL')
      .map((h) => [
        (h.firstElementChild ?? h).textContent!.trim(), // sem a quantidade
        [...h.nextElementSibling!.querySelectorAll('li a span:last-child')].map((s) => s.textContent!.trim()),
      ]),
  );
}
