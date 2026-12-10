import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalScroll, expectNoSeriousA11yViolations, waitForAnimations } from '../support/a11y';
import { joinTeam, newActor, type Actor } from '../support/actors';
import { apiWrite, expectJson, type Team } from '../support/api';
import { uniqueUser } from '../support/auth';
import {
  STATUS_NAMES,
  card,
  column,
  createBoardApi,
  createTaskApi,
  createTeamApi,
  openListView,
  statusByCategory,
  type Board,
  type Priority,
} from '../support/boards';
import {
  RX,
  addCommentApi,
  commentItem,
  createSubtaskApi,
  openCommentsTab,
  openHistoryTab,
  taskPanel,
  textFile,
  uploadOkApi,
  waitForApi,
} from '../support/details';
import { addHookApi, me } from '../support/hooks';
import { E2E_CONTEXT_OPTIONS } from '../support/locale';
import { deleteMessagesTo } from '../support/mailpit';
import { waitLive } from '../support/realtime';

// Fase 6: acabamento (docs/03-plano-de-implementacao.md, "QA [L]").
// - axe sem violação serious/critical nas telas principais;
// - smoke mobile 390×844 (login → quadro → abrir tarefa → comentar), sem rolagem horizontal no body;
// - smoke em en: troca o idioma pela interface e confere que nenhum texto da interface em pt aparece.

const usedEmails: string[] = [];

const LABEL_COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'] as const;
const PRIORITIES: Priority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

interface Fixture {
  a: Actor;
  b: Actor & { id: string };
  team: Team;
  board: Board;
  /** Tarefa "rica": etiquetas, responsável, prazo vencido, subtarefa, comentário, anexo e hook. */
  taskId: string;
  taskTitle: string;
}

/**
 * Equipe com dois membros e um quadro com dados em todas as formas que a interface desenha:
 * etiquetas nas 10 cores, as 4 prioridades, responsável, prazo vencido, subtarefa, comentário,
 * anexo e hook. Assim o axe mede contraste de etiqueta e prioridade de verdade.
 */
async function richBoard(browser: Browser, label: string): Promise<Fixture> {
  const a = await newActor(browser, label, usedEmails);
  const team = await createTeamApi(a.page, `E2E ${label} ${Date.now()}`);
  const board = await createBoardApi(a.page, team.id, `E2E Quadro ${label}`);
  const b = await newActor(browser, `${label}-b`, usedEmails);
  await joinTeam(a, b, team.id);
  const bId = (await me(b.page)).id;

  const labelIds: string[] = [];
  for (const color of LABEL_COLORS) {
    const created = await expectJson<{ id: string }>(
      await apiWrite(a.page, 'POST', `/api/boards/${board.id}/labels`, { name: `E2E ${color}`, color }),
      201,
    );
    labelIds.push(created.id);
  }

  const inProgress = statusByCategory(board, 'IN_PROGRESS');
  let rich: { id: string; title: string } | null = null;
  for (const [i, priority] of PRIORITIES.entries()) {
    const title = `E2E tarefa ${priority.toLowerCase()}`;
    const task = await createTaskApi(a.page, board.id, {
      title,
      priority,
      statusId: i % 2 === 0 ? statusByCategory(board, 'TODO').id : inProgress.id,
      dueDate: '2020-01-15',
      description: 'Descrição de teste',
    });
    await expectJson(
      await apiWrite(a.page, 'PATCH', `/api/tasks/${task.id}`, {
        labelIds: labelIds.slice(i * 3, i * 3 + 3).concat(i === 0 ? labelIds.slice(9) : []),
        assigneeId: i % 2 === 0 ? bId : null,
        version: task.version,
      }),
      200,
    );
    if (!rich) rich = { id: task.id, title };
  }

  await createSubtaskApi(a.page, board.id, rich!.id, { title: 'E2E subtarefa' });
  await addCommentApi(a.page, rich!.id, 'Comentário de teste');
  await uploadOkApi(a.page, rich!.id, textFile('anexo-e2e.txt', 'conteúdo'));
  await addHookApi(a.page, rich!.id, { trigger: 'ANY_CHANGE', recipientIds: [bId] });

  return { a, b: { ...b, id: bId }, team, board, taskId: rich!.id, taskTitle: rich!.title };
}

function boardUrl(f: Fixture, query = ''): string {
  return `/teams/${f.team.id}/boards/${f.board.id}${query}`;
}

async function closeAll(f: Fixture): Promise<void> {
  await f.a.context.close();
  await f.b.context.close();
}

test.afterAll(async () => {
  await deleteMessagesTo(usedEmails);
});

// =====================================================================
// Acessibilidade (axe)
// =====================================================================

test.describe('acessibilidade: axe sem serious/critical (fase 6)', () => {
  test('login', async ({ browser }) => {
    const context = await browser.newContext(E2E_CONTEXT_OPTIONS);
    const page = await context.newPage();
    await page.goto('/login');
    await expect(page.getByRole('link', { name: /google/i }).first()).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'login');
    await context.close();
  });

  test('rota desconhecida: página 404 traduzida com link para o início; "Pular para o conteúdo" é o primeiro Tab', async ({
    browser,
  }) => {
    const context = await browser.newContext(E2E_CONTEXT_OPTIONS);
    const page = await context.newPage();
    await page.goto('/rota-que-nao-existe/123');
    await expect(page).toHaveURL(/\/rota-que-nao-existe\/123$/);
    await expect(page.getByRole('heading', { level: 1, name: /^(página não encontrada|page not found)$/i })).toBeVisible();
    await expectNoSeriousA11yViolations(page, '404');

    // Skip link: primeiro foco da página, leva o foco ao <main>.
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: /^(pular para o conteúdo|skip to (main )?content)$/i });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();

    await page.getByRole('link', { name: /^(voltar para o início|back to (the )?home)$/i }).click();
    await expect(page).not.toHaveURL(/rota-que-nao-existe/);
    await context.close();
  });

  test('home da equipe, kanban, lista, painel da tarefa (abas), configurações do quadro e membros', async ({ browser }) => {
    test.setTimeout(90_000);
    const f = await richBoard(browser, 'a11y');
    const page = f.a.page;

    await page.goto(`/teams/${f.team.id}`);
    await expect(page.getByRole('main').getByText(f.board.name).first()).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'home da equipe');

    await page.goto(boardUrl(f));
    await waitLive(page);
    await expect(card(column(page, STATUS_NAMES.TODO), f.taskTitle)).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'kanban');

    await openListView(page);
    await expect(page.getByText(f.taskTitle).first()).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'lista');

    await page.goto(boardUrl(f, `?task=${f.taskId}`));
    const panel = taskPanel(page);
    await expect(panel.getByText('anexo-e2e.txt', { exact: true })).toBeVisible();
    await openCommentsTab(panel);
    await expect(commentItem(panel, 'Comentário de teste')).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'painel da tarefa (aba comentários)');
    await openHistoryTab(panel);
    await expect(panel.getByRole('tabpanel')).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'painel da tarefa (aba histórico)');

    await page.goto(`${boardUrl(f)}/settings`);
    await expect(page.getByText('E2E purple').first()).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'configurações do quadro');

    await page.goto(`/teams/${f.team.id}/members`);
    await expect(page.getByText(f.b.user.name).first()).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'membros');

    await closeAll(f);
  });
});

// =====================================================================
// Card do kanban (critério 4 do docs/01)
// =====================================================================

test.describe('card do kanban (fase 6, checklist)', () => {
  test('mostra título, prioridade, responsável (avatar), prazo, etiquetas e os contadores de subtarefas e comentários', async ({
    browser,
  }) => {
    const f = await richBoard(browser, 'card');
    const page = f.a.page;
    await page.goto(boardUrl(f));
    await waitLive(page);
    // A tarefa "rica" é LOW, com etiquetas gray/red/orange/pink, responsável B, prazo 15/01/2020,
    // 1 subtarefa, 1 comentário e 1 anexo.
    const todo = column(page, STATUS_NAMES.TODO);
    // O card inteiro é o `article` que contém o botão do título.
    const c = todo.getByRole('article').filter({ has: card(page, f.taskTitle) });
    await expect(c).toBeVisible();
    await expect(c).toContainText(f.taskTitle);
    await expect(c).toContainText(/baixa|low/i);
    for (const name of ['E2E gray', 'E2E red', 'E2E orange', 'E2E pink']) await expect(c).toContainText(name);
    await expect(c).toContainText(/15/);
    await expect(c).toContainText(/jan|01\/2020/i);
    await expect(c.getByTitle(f.b.user.name)).toBeVisible();
    await expect(c.getByTitle(/^(0 de 1 subtarefas finalizadas|0 of 1 subtasks? finished)$/i)).toBeVisible();
    await expect(c.getByTitle(/^(1 comentário|1 comment)$/i)).toBeVisible();
    await expect(c.getByTitle(/^(1 anexo|1 attachment)$/i)).toBeVisible();
    await closeAll(f);
  });
});

// =====================================================================
// Markdown (critério 6.1; docs/03 "Markdown [A]")
// =====================================================================

const MARKDOWN = [
  'Texto com **negrito importante** no meio.',
  '',
  '- item um',
  '- item dois',
  '',
  'Veja [o site de exemplo](https://example.com/doc).',
  '',
  '<script>alert(1)</script>',
  '',
  '<img src="x" onerror="window.__xss = 1">',
  '',
  '![imagem rastreio](https://example.com/pixel.png)',
  '',
  '[link perigoso](javascript:window.__xss=2)',
].join('\n');

test.describe('markdown renderizado e seguro (fase 6)', () => {
  test('descrição e comentário: strong, li, link com rel seguro; HTML cru como texto; sem script, imagem nem javascript:', async ({
    browser,
  }) => {
    const f = await richBoard(browser, 'markdown');
    const page = f.a.page;
    const dialogs: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    const pixelRequests: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('pixel.png')) pixelRequests.push(r.url());
    });

    const current = await expectJson<{ version: number }>(await page.request.get(`/api/tasks/${f.taskId}`), 200);
    await expectJson(await apiWrite(page, 'PATCH', `/api/tasks/${f.taskId}`, { description: MARKDOWN, version: current.version }), 200);
    await addCommentApi(page, f.taskId, MARKDOWN);

    await page.goto(boardUrl(f, `?task=${f.taskId}`));
    const panel = taskPanel(page);
    await expect(panel).toBeVisible();
    await openCommentsTab(panel);
    // Comentário de teste (do richBoard) + o de markdown.
    // Só na aba de comentários (a descrição também tem <li>); o markdown gera <li> dentro do comentário,
    // então o primeiro na ordem do documento é o item externo (o comentário).
    const commentsTab = panel.getByRole('tabpanel', { name: /^(comentários|comments)/i });
    const comment = commentItem(commentsTab, 'item um').first();
    await expect(comment).toBeVisible();

    // Duas renderizações no painel: a descrição (modo leitura por padrão) e o comentário.
    for (const [where, scope] of [
      ['painel (descrição + comentário)', panel],
      ['comentário', comment],
    ] as const) {
      await expect(scope.locator('strong', { hasText: 'negrito importante' }).first(), `strong em ${where}`).toBeVisible();
      await expect(scope.getByRole('listitem').filter({ hasText: /^item um$/ }).first(), `li em ${where}`).toBeVisible();
      const link = scope.getByRole('link', { name: 'o site de exemplo' }).first();
      await expect(link, `link em ${where}`).toHaveAttribute('href', 'https://example.com/doc');
      await expect(link).toHaveAttribute('target', '_blank');
      const rel = (await link.getAttribute('rel')) ?? '';
      expect(rel.split(/\s+/), `rel do link em ${where}`).toEqual(expect.arrayContaining(['noopener', 'noreferrer', 'nofollow']));
      // HTML cru aparece como texto.
      await expect(scope.getByText('<script>alert(1)</script>').first(), `script como texto em ${where}`).toBeVisible();
      // Imagem não carrega: vira link com o texto alternativo.
      await expect(scope.getByRole('link', { name: 'imagem rastreio' }).first(), `imagem vira link em ${where}`).toBeVisible();
      // javascript: não vira link clicável.
      const danger = scope.getByRole('link', { name: 'link perigoso' });
      for (const href of await danger.evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? ''))) {
        expect(href, `href perigoso em ${where}`).not.toMatch(/^\s*javascript:/i);
      }
    }

    // Uma vez na descrição e outra no comentário (o `.first()` acima não separa as duas).
    await expect(panel.locator('strong', { hasText: 'negrito importante' })).toHaveCount(2);
    await expect(panel.getByRole('link', { name: 'o site de exemplo' })).toHaveCount(2);

    // Nada executou: nenhum <script>/<img> real no painel, nenhum dialog, nenhum efeito colateral.
    expect(await panel.locator('script').count()).toBe(0);
    expect(await panel.locator('img[src="x"], img[src*="pixel.png"]').count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    expect(dialogs).toEqual([]);
    expect(pixelRequests).toEqual([]);
    await closeAll(f);
  });
});

// =====================================================================
// Mobile 390×844
// =====================================================================

const MOBILE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };
const DEV_SUBMIT = /^(entrar em modo dev|sign in .*dev.*)$/i;
const OPEN_MENU = /^(abrir menu de navegação|open navigation menu)$/i;

test.describe('mobile 390×844 (fase 6)', () => {
  test('login → quadro pelo menu → abrir tarefa → comentar, sem rolagem horizontal no body', async ({ browser }) => {
    const context = await browser.newContext({ ...E2E_CONTEXT_OPTIONS, ...MOBILE });
    const page = await context.newPage();
    const user = uniqueUser('mobile');
    usedEmails.push(user.email);

    // Login pelo formulário (dev-login).
    await page.goto('/login');
    await expectNoHorizontalScroll(page, 'login');
    await page.getByLabel(/^(e-mail|email)$/i).fill(user.email);
    await page.getByLabel(/^(nome|name)$/i).fill(user.name);
    await page.getByRole('button', { name: DEV_SUBMIT }).click();
    await expect(page).not.toHaveURL(/\/login/);
    // O dev-login troca a sessão e apaga o XSRF-TOKEN; as primeiras requisições do front geram um novo.
    // Espera a tela pós-login assentar antes de usar a API, para o header e o cookie serem o mesmo token.
    await expect(page.getByRole('textbox', { name: /^(nome da equipe|team name)$/i })).toBeVisible();
    await page.waitForLoadState('networkidle');

    // Dados pela API, na mesma sessão.
    const team = await createTeamApi(page, `E2E mobile ${Date.now()}`);
    const board = await createBoardApi(page, team.id, 'E2E Quadro mobile');
    const task = await createTaskApi(page, board.id, { title: 'E2E tarefa no celular', priority: 'HIGH' });
    await createTaskApi(page, board.id, { title: 'E2E outra tarefa', statusId: statusByCategory(board, 'DONE').id });

    await page.goto(`/teams/${team.id}`);
    await expectNoHorizontalScroll(page, 'home da equipe');

    // A barra lateral vira menu (drawer): abre e entra no quadro por ele.
    await page.getByRole('button', { name: OPEN_MENU }).click();
    const drawer = page.getByRole('dialog').or(page.getByRole('navigation')).filter({ hasText: board.name }).first();
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: board.name }).first().click();
    await expect(page).toHaveURL(new RegExp(`/boards/${board.id}`));
    await waitLive(page);
    await expectNoHorizontalScroll(page, 'kanban');

    // O kanban rola na horizontal dentro do próprio container, não no body.
    const doneColumn = column(page, STATUS_NAMES.DONE);
    await doneColumn.scrollIntoViewIfNeeded();
    await expect(card(doneColumn, 'E2E outra tarefa')).toBeVisible();
    await expectNoHorizontalScroll(page, 'kanban rolado até a última coluna');

    // Abre a tarefa: o painel ocupa a tela inteira.
    await page.goto(`/teams/${team.id}/boards/${board.id}`);
    await waitLive(page);
    await card(column(page, STATUS_NAMES.TODO), 'E2E tarefa no celular').click();
    const panel = taskPanel(page);
    await expect(panel).toBeVisible();
    await waitForAnimations(page);
    const box = await panel.boundingBox();
    expect(box, 'painel sem caixa').not.toBeNull();
    expect(box!.width, 'o painel da tarefa deveria ocupar a largura inteira no celular').toBeGreaterThanOrEqual(389);
    await expectNoHorizontalScroll(page, 'painel da tarefa');

    // Comenta.
    await openCommentsTab(panel);
    const body = `Comentário pelo celular ${Date.now()}`;
    const posted = waitForApi(page, 'POST', /\/api\/tasks\/[^/]+\/comments$/);
    await panel.getByRole('textbox', { name: RX.commentInput }).fill(body);
    await panel.getByRole('button', { name: RX.commentSubmit }).click();
    expect((await posted).status()).toBe(201);
    await expect(commentItem(panel, body)).toBeVisible();
    await expectNoHorizontalScroll(page, 'painel com comentário');

    // A lista também não pode empurrar o body.
    await page.goto(`/teams/${team.id}/boards/${board.id}?view=list`);
    await expect(page.getByText('E2E tarefa no celular').first()).toBeVisible();
    await expectNoHorizontalScroll(page, 'lista');

    expect((await expectJson<unknown[]>(await page.request.get(`/api/tasks/${task.id}/comments`), 200)).length).toBe(1);
    await context.close();
  });
});

// =====================================================================
// Idioma en
// =====================================================================

type Messages = { [key: string]: string | Messages };

function flatten(obj: Messages, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [kk, vv] of flatten(v, key)) out.set(kk, vv);
  }
  return out;
}

/**
 * Trechos que só existem em pt: para cada chave cujo texto difere do en, as partes fixas
 * (sem as interpolações {{...}}) com 5 caracteres ou mais que não aparecem no texto en.
 */
function portugueseOnlyFragments(): string[] {
  const load = (lang: string) =>
    flatten(JSON.parse(readFileSync(new URL(`../../frontend/src/locales/${lang}/common.json`, import.meta.url), 'utf8')) as Messages);
  const pt = load('pt-BR');
  const en = load('en');
  const allEnglish = [...en.values()].join('\n');
  const fragments = new Set<string>();
  for (const [key, ptValue] of pt) {
    const enValue = en.get(key) ?? '';
    if (ptValue === enValue) continue;
    for (const piece of ptValue.split(/\{\{[^}]+\}\}|<\/?\d+>/)) {
      const text = piece.trim().replace(/[.:,;!?…]+$/, '').trim();
      // Palavras iguais nos dois idiomas ("Status", "E-mail") não contam.
      if (text.length >= 5 && /\p{L}/u.test(text) && !enValue.includes(text) && !allEnglish.includes(text)) fragments.add(text);
    }
  }
  return [...fragments];
}

/** Texto visível e nomes acessíveis (aria-label, title, placeholder, alt) da página. */
async function visibleUiText(page: Page, scope?: Locator): Promise<string> {
  const root = scope ?? page.locator('body');
  return root.evaluate((el) => {
    const attrs = Array.from(el.querySelectorAll('[aria-label],[title],[placeholder],[alt]')).flatMap((n) =>
      ['aria-label', 'title', 'placeholder', 'alt'].map((a) => n.getAttribute(a) ?? ''),
    );
    return [(el as HTMLElement).innerText, ...attrs].join('\n');
  });
}

const PT_DATE = /\b\d{1,2} de (jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)/i;

test.describe('idioma en (fase 6)', () => {
  test('troca para English pela interface: nenhum texto em pt nas telas principais', async ({ browser }) => {
    test.setTimeout(90_000);
    const f = await richBoard(browser, 'en');
    const page = f.a.page;
    // Os nomes dos status e os dados criados no teste são conteúdo do usuário, não da interface.
    const userData = new Set([...f.board.statuses.map((s) => s.name)]);
    const fragments = portugueseOnlyFragments().filter((frag) => ![...userData].some((d) => d.includes(frag) || frag.includes(d)));
    expect(fragments.length, 'não achei textos exclusivos de pt nos locales').toBeGreaterThan(50);

    async function expectNoPortuguese(screen: string, scope?: Locator) {
      await waitForAnimations(page);
      const text = (await visibleUiText(page, scope))
        // conteúdo do usuário criado pelo teste
        .replace(/E2E[^\n]*/g, '')
        .replace(/Descrição de teste|Comentário de teste|anexo-e2e\.txt|conteúdo/g, '');
      const found = fragments.filter((frag) => text.includes(frag));
      expect(found, `texto em pt em "${screen}"`).toEqual([]);
      expect(text, `data em formato pt em "${screen}"`).not.toMatch(PT_DATE);
    }

    // Troca pelo seletor de idioma.
    await page.goto(`/teams/${f.team.id}`);
    await page.getByRole('button', { name: /^(pt|en), (idioma|language)$/i }).click();
    const saved = waitForApi(page, 'PATCH', /\/api\/me$/);
    await page.getByRole('menuitem', { name: /^english$/i }).click();
    expect((await saved).status()).toBe(200);
    expect((await me(page)).locale).toBe('en');
    await expect(page.locator('html')).toHaveAttribute('lang', /^en/);

    await expectNoPortuguese('home da equipe');

    await page.goto(boardUrl(f));
    await expect(page.getByText(/^live$/i).first()).toBeVisible({ timeout: 10_000 });
    await expectNoPortuguese('kanban');

    await openListView(page);
    await expect(page.getByText(f.taskTitle).first()).toBeVisible();
    await expectNoPortuguese('lista');

    await page.goto(boardUrl(f, `?task=${f.taskId}`));
    const panel = taskPanel(page);
    await expect(panel.getByText('anexo-e2e.txt', { exact: true })).toBeVisible();
    await openCommentsTab(panel);
    await expect(commentItem(panel, 'Comentário de teste')).toBeVisible();
    await expectNoPortuguese('painel da tarefa (comentários)', panel);
    await openHistoryTab(panel);
    await expect(panel.getByRole('tabpanel')).toBeVisible();
    await expectNoPortuguese('painel da tarefa (histórico)', panel);

    await page.goto(`${boardUrl(f)}/settings`);
    await expect(page.getByText('E2E purple').first()).toBeVisible();
    await expectNoPortuguese('configurações do quadro');

    await page.goto(`/teams/${f.team.id}/members`);
    await expect(page.getByText(f.b.user.name).first()).toBeVisible();
    await expectNoPortuguese('membros');

    // Continua em en depois de recarregar (vem do /api/me).
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', /^en/);
    await expectNoPortuguese('membros após reload');

    await closeAll(f);
  });
});
