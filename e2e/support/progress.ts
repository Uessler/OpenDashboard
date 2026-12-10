import { type APIResponse, type Locator, type Page } from '@playwright/test';
import { apiWrite, expectJson } from './api';
import type { Status } from './boards';
import { getTaskApi, type TaskUser } from './details';

// Fase 9: relatório de andamento (docs/03-plano-de-implementacao.md, "Fase 9: contrato e regras").

export type DeliveryStatus = Status & { countsAsDelivery: boolean };

interface AttentionList {
  count: number;
  tasks: { taskId: string; taskTitle: string; statusName: string; assignee: TaskUser | null }[];
}

export interface ProgressReport {
  scope: 'TEAM' | 'SELF';
  attention: { staleDays: number; taskCount: number; stale: AttentionList; overdue: AttentionList; unassigned: AttentionList };
  deliveries: {
    created: number;
    delivered: number;
    reopened: number;
    openNow: number;
    weeks: { weekStart: string; created: number; delivered: number }[];
  };
  cycle: {
    measuredCount: number;
    medianHours: number | null;
    p85Hours: number | null;
    statuses: { statusId: string; statusName: string; medianHours: number; taskCount: number }[];
  };
  workload: {
    user: TaskUser;
    active: boolean;
    notStarted: number;
    inProgress: number;
    overdue: number;
    stale: number;
    delivered: number;
  }[];
}

export function getProgress(page: Page, teamId: string, query: Record<string, string>): Promise<APIResponse> {
  return page.request.get(`/api/teams/${teamId}/reports/progress?${new URLSearchParams(query)}`);
}

export async function progressApi(page: Page, teamId: string, query: Record<string, string>): Promise<ProgressReport> {
  return expectJson<ProgressReport>(await getProgress(page, teamId, query), 200);
}

export async function createStatusApi(
  page: Page,
  boardId: string,
  body: { name: string; category: string; countsAsDelivery?: boolean },
): Promise<DeliveryStatus> {
  return expectJson<DeliveryStatus>(await apiWrite(page, 'POST', `/api/boards/${boardId}/statuses`, body), 201);
}

/** Leva a tarefa por uma sequência de status, como quem arrasta o card de coluna em coluna. */
export async function moveThrough(page: Page, taskId: string, ...statusIds: string[]): Promise<void> {
  for (const statusId of statusIds) {
    await expectJson(await apiWrite(page, 'POST', `/api/tasks/${taskId}/move`, { statusId }), 200);
  }
}

export async function assignApi(page: Page, taskId: string, assigneeId: string): Promise<void> {
  const { version } = await getTaskApi(page, taskId);
  await expectJson(await apiWrite(page, 'PATCH', `/api/tasks/${taskId}`, { assigneeId, version }), 200);
}

// ---------- Interface ----------
// Nomes acessíveis em pt-BR e en, concentrados aqui para ajustar num lugar só.
export const PROGRESS_RX = {
  tab: /^(andamento|progress)$/i,
  timeTab: /^(tempo gasto|time spent)$/i,
  delivered: /^(entregues no período|delivered in period)$/i,
  created: /^(criadas no período|created in period)$/i,
  openNow: /^(em aberto agora|open now)$/i,
  needsAttention: /^(precisam de atenção|need attention|needs attention)$/i,
  stale: /^(paradas|stale)$/i,
  overdue: /^(atrasadas|overdue)$/i,
  unassigned: /^(sem responsável|unassigned)$/i,
  chart: /^(gráfico de tarefas|chart of)/i,
  viewAsTable: /^(ver em tabela|view as table)$/i,
  ownWorkload: /^(sua carga|your workload)$/i,
};

/** Cartão de número do topo (o mesmo rótulo aparece na tabela de carga, que não é um parágrafo). */
export function kpiCard(page: Page, label: RegExp): Locator {
  return page.getByRole('main').locator('p').filter({ hasText: label }).locator('xpath=..');
}

/** Bloco de "Precisa de atenção" (Paradas, Atrasadas, Sem responsável), pelo título. */
export function attentionGroup(page: Page, title: RegExp): Locator {
  return page
    .getByRole('main')
    .getByRole('heading', { name: title })
    .locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]');
}

export function deliveryBars(page: Page): Locator {
  return page.getByRole('group', { name: PROGRESS_RX.chart }).getByRole('button');
}
