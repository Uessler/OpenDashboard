import { type APIResponse, type Locator, type Page } from '@playwright/test';
import { apiWrite, expectJson } from './api';
import type { TaskUser } from './details';

// Fase 8: tempo gasto e relatórios (docs/03-plano-de-implementacao.md, "Fase 8: contrato e regras").

export interface TimeEntry {
  id: string;
  taskId: string;
  user: TaskUser;
  minutes: number;
  workedOn: string;
  note: string | null;
  version: number;
}

export interface TaskTime {
  entries: TimeEntry[];
  ownMinutes: number;
  subtaskMinutes: number;
  totalMinutes: number;
}

export interface TimeReport {
  from: string;
  to: string;
  scope: 'TEAM' | 'SELF';
  teamMinutes: number;
  selectedMinutes: number;
  byUser: { user: TaskUser; active: boolean; minutes: number; taskCount: number }[];
  byTask: {
    taskId: string;
    taskTitle: string;
    parentNumber: number | null;
    boardId: string;
    user: TaskUser;
    minutes: number;
    lastWorkedOn: string;
  }[];
}

// ---------- API ----------

export function postTime(page: Page, taskId: string, body: Record<string, unknown>): Promise<APIResponse> {
  return apiWrite(page, 'POST', `/api/tasks/${taskId}/time-entries`, body);
}

export async function logTimeApi(
  page: Page,
  taskId: string,
  minutes: number,
  workedOn: string,
  note?: string,
): Promise<TimeEntry> {
  return expectJson<TimeEntry>(await postTime(page, taskId, { minutes, workedOn, note }), 201);
}

export async function taskTimeApi(page: Page, taskId: string): Promise<TaskTime> {
  return expectJson<TaskTime>(await page.request.get(`/api/tasks/${taskId}/time-entries`), 200);
}

export function getReport(page: Page, teamId: string, query: Record<string, string>): Promise<APIResponse> {
  return page.request.get(`/api/teams/${teamId}/reports/time?${new URLSearchParams(query)}`);
}

export async function reportApi(page: Page, teamId: string, query: Record<string, string>): Promise<TimeReport> {
  return expectJson<TimeReport>(await getReport(page, teamId, query), 200);
}

/** Hoje (YYYY-MM-DD) no fuso do navegador do teste, que é o que o formulário usa. */
export function browserToday(page: Page): Promise<string> {
  return page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
}

// ---------- Interface ----------
// Nomes acessíveis em pt-BR e en, concentrados aqui para ajustar num lugar só.
export const TIME_RX = {
  section: /^(tempo gasto|time spent)$/i,
  duration: /^(duração|duration)$/i,
  date: /^(dia|date)$/i,
  note: /^(observação|note)$/i,
  submit: /^(registrar|log time)$/i,
  save: /^(salvar|save)$/i,
  edit: /^(editar registro|edit .* entry)/i,
  remove: /^(excluir registro|delete .* entry)/i,
  removeDialog: /^(excluir registro de tempo|delete time entry)$/i,
  confirmRemove: /^(excluir registro|delete entry)$/i,
  missingUnit: /^(informe a unidade: 1h 30m ou 90m\.|include the unit: 1h 30m or 90m\.)$/i,
  tab: /^(tempo gasto|time spent)$/i,
  reports: /^(relatórios|reports)$/i,
  download: /^(baixar planilha|download spreadsheet)$/i,
  period: /^(período|period)$/i,
  custom: /^(personalizado|custom)$/i,
  from: /^(de|from)$/i,
  to: /^(até|to)$/i,
  person: /^(pessoa|person)$/i,
  board: /^(quadro|board)$/i,
  teamTotal: /^(total da equipe|team total)$/i,
  selectedTotal: /^(total selecionado|selected total)$/i,
  teamCard: /^(equipe|team)$/i,
  youCard: /^(você|you)$/i,
  memberNotice: /^(exibindo o total da equipe e o seu tempo\.|showing the team total and your own time\.)/i,
};

/** Atalho de duração: "30m, somar" / "30m, add". */
export function quickAdd(section: Locator, label: string): Locator {
  return section.getByRole('button', { name: new RegExp(`^${label}\\s?, (somar|add)$`, 'i') });
}

export function timeSection(scope: Page | Locator): Locator {
  return scope.getByRole('region', { name: TIME_RX.section });
}

/** Registros da lista (o item em edição tem o botão Salvar). */
export function timeItems(section: Locator): Locator {
  return section.getByRole('listitem');
}

/** Cartão de resumo do relatório, pelo rótulo. */
export function summaryCard(page: Page, label: RegExp): Locator {
  return page.getByRole('main').getByText(label).locator('xpath=..');
}

export async function chooseOption(page: Page, filter: RegExp, option: string | RegExp): Promise<void> {
  await page.getByRole('combobox', { name: filter }).click();
  await page.getByRole('option', typeof option === 'string' ? { name: option, exact: true } : { name: option }).click();
}
