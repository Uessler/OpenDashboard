import { expect, type Locator, type Page } from '@playwright/test';
import { apiWrite, expectJson, type Team } from './api';

// Tipos do contrato da Fase 2 (docs/03-plano-de-implementacao.md, "Fase 2: contrato e regras").
export type Category = 'TODO' | 'IN_PROGRESS' | 'DONE';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface Status {
  id: string;
  name: string;
  category: Category;
  position: string;
  version: number;
}

export interface Board {
  id: string;
  teamId: string;
  name: string;
  description: string | null;
  statuses: Status[];
  labels: { id: string; name: string; color: string }[];
  version: number;
}

export interface TaskSummary {
  id: string;
  number: number;
  title: string;
  statusId: string;
  position: string;
  priority: Priority;
  version: number;
}

// ---------- API (setup e verificações) ----------

export async function createTeamApi(page: Page, name: string): Promise<Team> {
  return expectJson<Team>(await apiWrite(page, 'POST', '/api/teams', { name }), 201);
}

export async function createBoardApi(page: Page, teamId: string, name: string): Promise<Board> {
  return expectJson<Board>(await apiWrite(page, 'POST', `/api/teams/${teamId}/boards`, { name }), 201);
}

export async function getBoardApi(page: Page, boardId: string): Promise<Board> {
  return expectJson<Board>(await page.request.get(`/api/boards/${boardId}`), 200);
}

export async function createTaskApi(
  page: Page,
  boardId: string,
  body: { title: string; statusId?: string; priority?: Priority; description?: string; dueDate?: string },
): Promise<TaskSummary> {
  return expectJson<TaskSummary>(await apiWrite(page, 'POST', `/api/boards/${boardId}/tasks`, body), 201);
}

/** Tarefas do quadro na ordem do contrato (posição do status, depois posição da tarefa). */
export async function listTasksApi(page: Page, boardId: string, query = ''): Promise<TaskSummary[]> {
  return expectJson<TaskSummary[]>(await page.request.get(`/api/boards/${boardId}/tasks${query}`), 200);
}

export function statusByCategory(board: Board, category: Category): Status {
  const status = board.statuses.find((s) => s.category === category);
  expect(status, `quadro sem status ${category}`).toBeDefined();
  return status!;
}

// ---------- Interface ----------
// Nomes acessíveis em pt-BR e en, concentrados aqui para ajustar num lugar só.
const RX = {
  newBoard: /^(novo quadro|new board|criar quadro|create board)$/i,
  boardName: /^(nome do quadro|board name)$/i,
  createBoard: /^(criar quadro|criar|create board|create)$/i,
  addTask: /^(adicionar tarefa|add task)$/i,
  listView: /^(lista|list)$/i,
  boardView: /^(quadro|board)$/i,
  priorityFilter: /^(prioridade|priority)$/i,
};

/** Nome acessível das colunas do kanban: "Coluna {status}" / "Column {status}". */
export const STATUS_NAMES = {
  TODO: /^(coluna a fazer|column to do)$/i,
  IN_PROGRESS: /^(coluna em andamento|column in progress)$/i,
  DONE: /^(coluna concluído|column done)$/i,
};

export async function createBoardViaUi(page: Page, teamId: string, name: string): Promise<string> {
  await page.goto(`/teams/${teamId}`);
  // Há atalhos repetidos (barra lateral, cabeçalho e estado vazio): usa o da área principal.
  await page.getByRole('main').getByRole('button', { name: RX.newBoard }).first().click();
  await page.getByLabel(RX.boardName).fill(name);
  await page.getByRole('button', { name: RX.createBoard }).click();
  await expect(page).toHaveURL(/\/boards\/[0-9a-f-]{36}/i);
  const match = /\/boards\/([0-9a-f-]{36})/i.exec(page.url());
  return match![1]!;
}

/** Coluna do kanban (role=region com o nome do status). */
export function column(page: Page, name: RegExp | string): Locator {
  return page.getByRole('region', { name });
}

/** Card de tarefa: o botão do título (abre o painel). */
export function card(scope: Page | Locator, title: string): Locator {
  return scope.getByRole('button', { name: title, exact: true });
}

/** Alça de arraste do card: "Arrastar tarefa #n {título}" / "Drag task #n {title}". */
export function cardHandle(scope: Page | Locator, title: string): Locator {
  return scope.getByRole('button', {
    name: new RegExp(`^(arrastar tarefa|drag task) #\\d+ ${escapeRegExp(title)}$`, 'i'),
  });
}

/** Títulos dos cards de uma coluna, na ordem visual. */
export async function cardTitlesIn(page: Page, columnName: RegExp | string, titles: string[]): Promise<string[]> {
  const col = column(page, columnName);
  const found: { title: string; y: number }[] = [];
  for (const title of titles) {
    const c = card(col, title);
    if ((await c.count()) === 0) continue;
    const box = await c.first().boundingBox();
    if (box) found.push({ title, y: box.y });
  }
  return found.sort((a, b) => a.y - b.y).map((f) => f.title);
}

export async function quickCreateTask(page: Page, columnName: RegExp | string, title: string): Promise<void> {
  const col = column(page, columnName);
  await col.getByRole('button', { name: RX.addTask }).click();
  const input = col.getByRole('textbox', { name: /^(título da nova tarefa em|title of the new task in|new task title in) /i });
  await input.fill(title);
  const created = page.waitForResponse((r) => /\/api\/boards\/[^/]+\/tasks$/.test(r.url()) && r.request().method() === 'POST');
  await input.press('Enter');
  expect((await created).status()).toBe(201);
  await expect(card(col, title)).toBeVisible();
}

/**
 * Arrasta com o ponteiro em etapas, como o PointerSensor do dnd-kit espera
 * (ele só ativa depois de alguns pixels de movimento).
 */
export async function dragWithMouse(page: Page, source: Locator, target: Locator): Promise<void> {
  await source.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  expect(from && to, 'origem/destino sem bounding box').toBeTruthy();
  const sx = from!.x + from!.width / 2;
  const sy = from!.y + from!.height / 2;
  const tx = to!.x + to!.width / 2;
  const ty = to!.y + Math.min(to!.height / 2, 80);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 8, sy + 8, { steps: 4 });
  await page.mouse.move(tx, ty, { steps: 20 });
  await page.mouse.move(tx, ty + 2, { steps: 2 });
  await page.mouse.up();
}

/** Arrasta e solta logo abaixo do alvo (por exemplo, abaixo do último card da coluna). */
export async function dragBelow(page: Page, source: Locator, target: Locator): Promise<void> {
  await source.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  expect(from && to, 'origem/destino sem bounding box').toBeTruthy();
  const sx = from!.x + from!.width / 2;
  const sy = from!.y + from!.height / 2;
  const tx = to!.x + to!.width / 2;
  const ty = to!.y + to!.height * 1.3;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 8, sy + 8, { steps: 4 });
  await page.mouse.move(tx, ty, { steps: 25 });
  await page.mouse.move(tx, ty + 1, { steps: 2 });
  await page.mouse.up();
}

/** Reordena pelo teclado (KeyboardSensor + sortableKeyboardCoordinates). */
export async function moveWithKeyboard(page: Page, source: Locator, key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight', times: number): Promise<void> {
  await source.focus();
  await page.keyboard.press('Space');
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key);
    await page.waitForTimeout(150); // deixa a animação de sortable assentar
  }
  await page.keyboard.press('Space');
}

export async function openListView(page: Page): Promise<void> {
  await page.getByRole('button', { name: RX.listView }).first().click();
  await expect(page).toHaveURL(/[?&]view=list/);
}

export async function filterPriority(page: Page, optionName: RegExp): Promise<void> {
  await page.getByRole('button', { name: RX.priorityFilter }).first().click();
  await page.getByRole('menuitemcheckbox', { name: optionName }).first().click();
  await page.keyboard.press('Escape');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
