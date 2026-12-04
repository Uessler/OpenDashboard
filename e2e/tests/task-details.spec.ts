import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { newActor, joinTeam, type Actor } from '../support/actors';
import { apiWrite, expectJson, expectProblem, type Team } from '../support/api';
import {
  STATUS_NAMES,
  column,
  createBoardApi,
  createTaskApi,
  createTeamApi,
  getBoardApi,
  listTasksApi,
  statusByCategory,
  type Board,
} from '../support/boards';
import {
  MAX_ATTACHMENT_BYTES,
  RX,
  addCommentApi,
  attachmentItem,
  commentItem,
  createSubtaskApi,
  getTaskApi,
  historyApi,
  listAttachmentsApi,
  listCommentsApi,
  listSubtasksApi,
  openCommentsTab,
  openHistoryTab,
  taskPanel,
  textFile,
  uploadApi,
  uploadOkApi,
  waitForApi,
  type Comment,
  type TaskDetail,
  type TaskSummaryV3,
} from '../support/details';
import { deleteMessagesTo } from '../support/mailpit';

// Fase 3: subtarefas, comentários, anexos e histórico (docs/03-plano-de-implementacao.md, "E2E [L]").

const usedEmails: string[] = [];

/**
 * Pasta dos anexos no disco do backend (padrão `./data/attachments` rodando em backend/).
 * Só é conferida se existir: o E2E pode rodar contra um backend em outra máquina.
 */
const ATTACHMENTS_DIR = process.env.E2E_ATTACHMENTS_DIR ?? path.resolve(import.meta.dirname, '../../backend/data/attachments');

async function setup(browser: Browser, label: string): Promise<{ a: Actor; team: Team; board: Board }> {
  const a = await newActor(browser, label, usedEmails);
  const team = await createTeamApi(a.page, `E2E ${label} ${Date.now()}`);
  const board = await createBoardApi(a.page, team.id, `E2E Quadro ${label}`);
  return { a, team, board };
}

function boardUrl(team: Team, board: Board, query = ''): string {
  return `/teams/${team.id}/boards/${board.id}${query}`;
}

function cardBox(page: Page, taskId: string) {
  return page.locator(`[data-task-id="${taskId}"]`);
}

test.afterAll(async () => {
  await deleteMessagesTo(usedEmails);
});

// =====================================================================
// Interface
// =====================================================================

test.describe('detalhes da tarefa na interface (fase 3)', () => {
  test('comentar, editar o próprio ("(editado)") e apagar; outro membro não vê os botões de editar', async ({
    browser,
  }) => {
    const { a, team, board } = await setup(browser, 'comments-ui');
    const m = await newActor(browser, 'comments-member', usedEmails);
    await joinTeam(a, m, team.id, 'MEMBER');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E tarefa com comentários' });

    await a.page.goto(boardUrl(team, board, `?task=${task.id}`));
    const panel = taskPanel(a.page);
    await openCommentsTab(panel);

    // Comentar.
    const body = `Primeiro comentário ${Date.now()}`;
    const posted = waitForApi(a.page, 'POST', /\/api\/tasks\/[^/]+\/comments$/);
    await panel.getByRole('textbox', { name: RX.commentInput }).fill(body);
    await panel.getByRole('button', { name: RX.commentSubmit }).click();
    expect((await posted).status()).toBe(201);
    const mine = commentItem(panel, body);
    await expect(mine).toBeVisible();
    await expect(mine).not.toContainText(RX.edited);

    // Editar o próprio: aparece "(editado)".
    const edited = `${body} (revisto)`;
    await mine.getByRole('button', { name: RX.editComment }).click();
    // O editor do comentário: pelo nome acessível ou o campo que recebeu o foco.
    const editor = panel.getByRole('textbox', { name: RX.editCommentInput }).or(a.page.locator('textarea:focus'));
    await expect(editor.first()).toHaveValue(body);
    await editor.first().fill(edited);
    const patched = waitForApi(a.page, 'PATCH', /\/api\/comments\/[^/]+$/);
    await panel.getByRole('button', { name: RX.saveComment }).click();
    expect((await patched).status()).toBe(200);
    const mineEdited = commentItem(panel, edited);
    await expect(mineEdited).toContainText(RX.edited);
    const [saved] = await listCommentsApi(a.page, task.id);
    expect(saved?.body).toBe(edited);
    expect(saved?.editedAt).not.toBeNull();

    // O membro comenta e abre o painel: no comentário do dono não há editar nem apagar
    // (MEMBER só apaga o próprio); no dele, há.
    const memberBody = `Comentário do membro ${Date.now()}`;
    await addCommentApi(m.page, task.id, memberBody);
    await m.page.goto(boardUrl(team, board, `?task=${task.id}`));
    const mPanel = taskPanel(m.page);
    await openCommentsTab(mPanel);
    const ownersInMemberView = commentItem(mPanel, edited);
    await expect(ownersInMemberView).toBeVisible();
    await expect(ownersInMemberView.getByRole('button', { name: RX.editComment })).toHaveCount(0);
    await expect(ownersInMemberView.getByRole('button', { name: RX.deleteComment })).toHaveCount(0);
    await expect(commentItem(mPanel, memberBody).getByRole('button', { name: RX.editComment })).toBeVisible();

    // O dono (OWNER) vê o comentário do membro: pode apagar, mas não editar.
    await a.page.reload();
    await openCommentsTab(panel);
    const membersInOwnerView = commentItem(panel, memberBody);
    await expect(membersInOwnerView).toBeVisible();
    await expect(membersInOwnerView.getByRole('button', { name: RX.editComment })).toHaveCount(0);
    await expect(membersInOwnerView.getByRole('button', { name: RX.deleteComment })).toBeVisible();

    // Apagar o próprio.
    const deleted = waitForApi(a.page, 'DELETE', /\/api\/comments\/[^/]+$/);
    await commentItem(panel, edited).getByRole('button', { name: RX.deleteComment }).click();
    await confirmIfAsked(a.page);
    expect((await deleted).status()).toBe(204);
    await expect(commentItem(panel, edited)).toHaveCount(0);
    expect((await listCommentsApi(a.page, task.id)).map((c) => c.body)).toEqual([memberBody]);

    await a.context.close();
    await m.context.close();
  });

  test('anexo: enviar, baixar (conteúdo igual), remover; > 25 MB recusado no front e 413 na API', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'attach-ui');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E tarefa com anexo' });
    await a.page.goto(boardUrl(team, board, `?task=${task.id}`));
    const panel = taskPanel(a.page);

    // Enviar pelo seletor de arquivos.
    const content = `conteúdo do anexo ${Date.now()}\nlinha 2 — acentuação ok\n`;
    const fileName = `e2e-anexo-${Date.now()}.txt`;
    const uploaded = waitForApi(a.page, 'POST', /\/api\/tasks\/[^/]+\/attachments$/);
    await panel.locator('input[type="file"]').first().setInputFiles(textFile(fileName, content));
    expect((await uploaded).status()).toBe(201);
    const row = attachmentItem(panel, fileName);
    await expect(row).toBeVisible();

    // Baixar: o navegador recebe um download com o mesmo nome e o mesmo conteúdo.
    const downloadEvent = a.page.waitForEvent('download');
    await row.getByRole('link').first().click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe(fileName);
    expect(await readFile((await download.path())!, 'utf8')).toBe(content);

    // Enviar arrastando e soltando na área de upload.
    const dropName = `e2e-solto-${Date.now()}.txt`;
    const dropzone = panel.getByText(/(arraste|solte|drag|drop)/i).first();
    const dataTransfer = await a.page.evaluateHandle(
      ({ name, text }) => {
        const dt = new DataTransfer();
        dt.items.add(new File([text], name, { type: 'text/plain' }));
        return dt;
      },
      { name: dropName, text: 'solto' },
    );
    const dropped = waitForApi(a.page, 'POST', /\/api\/tasks\/[^/]+\/attachments$/);
    await dropzone.dispatchEvent('dragenter', { dataTransfer });
    await dropzone.dispatchEvent('dragover', { dataTransfer });
    await dropzone.dispatchEvent('drop', { dataTransfer });
    expect((await dropped).status()).toBe(201);
    await expect(attachmentItem(panel, dropName)).toBeVisible();

    // Remover.
    const removed = waitForApi(a.page, 'DELETE', /\/api\/attachments\/[^/]+$/);
    await row.getByRole('button', { name: RX.removeAttachment }).click();
    await confirmIfAsked(a.page);
    expect((await removed).status()).toBe(204);
    await expect(attachmentItem(panel, fileName)).toHaveCount(0);
    expect((await listAttachmentsApi(a.page, task.id)).map((x) => x.fileName)).toEqual([dropName]);

    // Acima de 25 MB: o front recusa antes de enviar, com mensagem traduzida.
    let uploadRequests = 0;
    a.page.on('request', (r) => {
      if (r.method() === 'POST' && /\/attachments$/.test(r.url())) uploadRequests++;
    });
    await panel.locator('input[type="file"]').first().setInputFiles({
      name: 'e2e-grande.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc(MAX_ATTACHMENT_BYTES + 1),
    });
    // A dica "Até 25 MB por arquivo" está sempre na tela: o erro é o alerta.
    await expect(panel.getByRole('alert').filter({ hasText: /25\s?MB/i })).toBeVisible();
    await a.page.waitForTimeout(500);
    expect(uploadRequests, 'o front não deveria enviar arquivo acima de 25 MB').toBe(0);
    await expect(attachmentItem(panel, 'e2e-grande.bin')).toHaveCount(0);

    // Direto na API: 413 attachment.too_large.
    await expectProblem(
      await uploadApi(a.page, task.id, {
        name: 'e2e-grande.bin',
        mimeType: 'application/octet-stream',
        buffer: Buffer.alloc(MAX_ATTACHMENT_BYTES + 1),
      }),
      413,
      'attachment.too_large',
    );

    await a.context.close();
  });

  test('subtarefa: criar, marcar como concluída e ver o progresso no pai e no card', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'subtasks-ui');
    const done = statusByCategory(board, 'DONE');
    const parent = await createTaskApi(a.page, board.id, { title: 'E2E tarefa pai' });

    await a.page.goto(boardUrl(team, board, `?task=${parent.id}`));
    const panel = taskPanel(a.page);

    // Criar duas subtarefas pelo campo rápido.
    for (const title of ['E2E sub 1', 'E2E sub 2']) {
      const created = waitForApi(a.page, 'POST', /\/api\/boards\/[^/]+\/tasks$/);
      const input = panel.getByRole('textbox', { name: RX.subtaskInput });
      await input.fill(title);
      await input.press('Enter');
      const response = await created;
      expect(response.status()).toBe(201);
      expect(((await response.json()) as TaskSummaryV3).parentId).toBe(parent.id);
      await expect(panel.getByText(title, { exact: true })).toBeVisible();
    }
    await expect(panel.getByText(/^0\s*\/\s*2$/).first()).toBeVisible();

    // Marcar a primeira: vai para o primeiro status DONE, no fim da coluna.
    const moved = waitForApi(a.page, 'POST', /\/api\/tasks\/[^/]+\/move$/);
    await panel.getByRole('checkbox', { name: /E2E sub 1/ }).click();
    expect((await moved).status()).toBe(200);
    await expect(panel.getByText(/^1\s*\/\s*2$/).first()).toBeVisible();
    const subs = await listSubtasksApi(a.page, parent.id);
    expect(subs.map((s) => s.title)).toEqual(['E2E sub 1', 'E2E sub 2']);
    expect(subs[0]!.statusId).toBe(done.id);
    const doneColumn = (await listTasksApi(a.page, board.id)).filter((t) => t.statusId === done.id);
    expect(doneColumn.at(-1)!.title).toBe('E2E sub 1');

    const parentNow = await getTaskApi(a.page, parent.id);
    expect(parentNow).toMatchObject({ subtaskCount: 2, subtaskDoneCount: 1 });

    // Fecha o painel: o card do pai mostra 1/2 e as subtarefas mostram ↳ #<pai>.
    await a.page.goto(boardUrl(team, board));
    await expect(cardBox(a.page, parent.id)).toContainText(/1\s*\/\s*2/);
    await expect(cardBox(a.page, subs[1]!.id)).toContainText(`↳ #${parent.number}`);
    // Com filtro que esconde o pai, a subtarefa continua mostrando o número dele.
    await a.page.goto(boardUrl(team, board, `?status=${done.id}`));
    await expect(cardBox(a.page, subs[0]!.id)).toContainText(`↳ #${parent.number}`);
    await a.page.goto(boardUrl(team, board));
    await expect(column(a.page, STATUS_NAMES.DONE).getByText('E2E sub 1', { exact: true })).toBeVisible();

    // A lista também mostra o contador.
    await a.page.goto(boardUrl(team, board, '?view=list'));
    await expect(a.page.getByRole('row', { name: /E2E tarefa pai/ })).toContainText(/1\s*\/\s*2/);

    // Clicar na subtarefa abre ela no mesmo painel (?task=<id>), com link de volta para o pai.
    await a.page.goto(boardUrl(team, board, `?task=${parent.id}`));
    await panel.getByRole('link', { name: /E2E sub 2/ }).or(panel.getByRole('button', { name: /E2E sub 2/ })).first().click();
    await expect(a.page).toHaveURL(new RegExp(`[?&]task=${subs[1]!.id}`));
    await panel.getByRole('link', { name: RX.backToParent }).or(panel.getByRole('button', { name: RX.backToParent })).first().click();
    await expect(a.page).toHaveURL(new RegExp(`[?&]task=${parent.id}`));

    await a.context.close();
  });

  test('histórico mostra a mudança de status e de prioridade', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'history-ui');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E tarefa com histórico', priority: 'MEDIUM' });

    await a.page.goto(boardUrl(team, board, `?task=${task.id}`));
    const panel = taskPanel(a.page);

    const moved = waitForApi(a.page, 'POST', new RegExp(`/api/tasks/${task.id}/move$`));
    await panel.getByRole('combobox', { name: /^status$/i }).click();
    await a.page.getByRole('option', { name: /^(em andamento|in progress)$/i }).click();
    expect((await moved).status()).toBe(200);

    const patched = waitForApi(a.page, 'PATCH', new RegExp(`/api/tasks/${task.id}$`));
    await panel.getByRole('combobox', { name: /^(prioridade|priority)$/i }).click();
    await a.page.getByRole('option', { name: /^(alta|high)$/i }).click();
    expect((await patched).status()).toBe(200);

    await openHistoryTab(panel);
    const timeline = panel.getByRole('tabpanel');
    await expect(timeline.getByText(/status.*A fazer.*Em andamento/i)).toBeVisible();
    await expect(timeline.getByText(/prioridade.*Média.*Alta/i)).toBeVisible();
    await expect(timeline.getByText(a.user.name).first()).toBeVisible();

    await a.context.close();
  });
});

// =====================================================================
// Isolamento entre equipes
// =====================================================================

test.describe('isolamento entre equipes (fase 3)', () => {
  test('comentários, anexos, download, histórico e subtarefas de outra equipe respondem 404', async ({ browser }) => {
    const { a, board } = await setup(browser, 'isolated-details');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E secreta' });
    const sub = await createSubtaskApi(a.page, board.id, task.id, { title: 'E2E sub secreta' });
    const comment = await addCommentApi(a.page, task.id, 'comentário secreto');
    const attachment = await uploadOkApi(a.page, task.id, textFile('segredo.txt', 'conteúdo secreto'));

    const outsider = await newActor(browser, 'details-outsider', usedEmails);
    const p = outsider.page;
    const nf = (r: Parameters<typeof expectProblem>[0]) => expectProblem(r, 404, 'resource.not_found');

    await nf(await p.request.get(`/api/tasks/${task.id}/comments`));
    await nf(await apiWrite(p, 'POST', `/api/tasks/${task.id}/comments`, { body: 'x' }));
    await nf(await apiWrite(p, 'PATCH', `/api/comments/${comment.id}`, { body: 'x', version: comment.version }));
    await nf(await apiWrite(p, 'DELETE', `/api/comments/${comment.id}`));
    await nf(await p.request.get(`/api/tasks/${task.id}/attachments`));
    await nf(await uploadApi(p, task.id, textFile('x.txt', 'x')));
    await nf(await p.request.get(`/api/attachments/${attachment.id}/content`));
    await nf(await apiWrite(p, 'DELETE', `/api/attachments/${attachment.id}`));
    await nf(await p.request.get(`/api/tasks/${task.id}/history`));
    await nf(await p.request.get(`/api/tasks/${task.id}/subtasks`));
    await nf(await p.request.get(`/api/tasks/${sub.id}`));
    await nf(await apiWrite(p, 'POST', `/api/boards/${board.id}/tasks`, { title: 'x', parentId: task.id }));

    // Usar a tarefa da outra equipe como pai no próprio quadro não revela nada: 400 como id inexistente.
    const ownTeam = await createTeamApi(p, `E2E outsider ${Date.now()}`);
    const ownBoard = await createBoardApi(p, ownTeam.id, 'E2E Quadro outsider');
    await expectProblem(
      await apiWrite(p, 'POST', `/api/boards/${ownBoard.id}/tasks`, { title: 'x', parentId: task.id }),
      400,
      'task.invalid_parent',
    );

    // Nada mudou para o dono.
    expect((await listCommentsApi(a.page, task.id)).map((c) => c.body)).toEqual(['comentário secreto']);
    expect((await listAttachmentsApi(a.page, task.id)).map((x) => x.id)).toEqual([attachment.id]);
    const ok = await a.page.request.get(`/api/attachments/${attachment.id}/content`);
    expect(ok.status()).toBe(200);
    expect(await ok.text()).toBe('conteúdo secreto');

    await a.context.close();
    await outsider.context.close();
  });
});

// =====================================================================
// Regras da API
// =====================================================================

test.describe('regras da API de comentários (fase 3)', () => {
  test('validação, ordem, 409 de versão, editedAt e commentCount', async ({ browser }) => {
    const { a, board } = await setup(browser, 'comments-api');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E comentários' });
    const url = `/api/tasks/${task.id}/comments`;

    await expectProblem(await apiWrite(a.page, 'POST', url, { body: '' }), 400);
    await expectProblem(await apiWrite(a.page, 'POST', url, { body: '   \n\t ' }), 400);
    await expectProblem(await apiWrite(a.page, 'POST', url, { body: 'x'.repeat(10_001) }), 400);
    const long = await addCommentApi(a.page, task.id, 'y'.repeat(10_000));
    const first = await addCommentApi(a.page, task.id, 'primeiro');
    expect(first.editedAt).toBeNull();
    expect(first.author.name).toBe(a.user.name);

    // Do mais antigo para o mais novo.
    expect((await listCommentsApi(a.page, task.id)).map((c) => c.id)).toEqual([long.id, first.id]);

    const edited = await expectJson<Comment>(
      await apiWrite(a.page, 'PATCH', `/api/comments/${first.id}`, { body: 'primeiro (editado)', version: first.version }),
      200,
    );
    expect(edited.editedAt).not.toBeNull();
    expect(edited.version).toBeGreaterThan(first.version);
    await expectProblem(
      await apiWrite(a.page, 'PATCH', `/api/comments/${first.id}`, { body: 'atrasado', version: first.version }),
      409,
      'comment.version_conflict',
    );
    await expectProblem(
      await apiWrite(a.page, 'PATCH', `/api/comments/${first.id}`, { body: '  ', version: edited.version }),
      400,
    );

    expect((await getTaskApi(a.page, task.id)).commentCount).toBe(2);
    const summary = (await listTasksApi(a.page, board.id)).find((t) => t.id === task.id) as TaskSummaryV3;
    expect(summary.commentCount).toBe(2);

    // Comentários não entram no histórico.
    expect((await historyApi(a.page, task.id)).map((h) => h.field)).not.toContain('comment');
    await a.context.close();
  });

  test('permissões: editar só o autor; apagar o autor, OWNER ou ADMIN', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'comments-perms');
    const m = await newActor(browser, 'comments-perms-member', usedEmails);
    const adm = await newActor(browser, 'comments-perms-admin', usedEmails);
    await joinTeam(a, m, team.id, 'MEMBER');
    await joinTeam(a, adm, team.id, 'ADMIN');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E permissões' });

    const ownersComment = await addCommentApi(a.page, task.id, 'do dono');
    const membersComment = await addCommentApi(m.page, task.id, 'do membro');
    const membersSecond = await addCommentApi(m.page, task.id, 'do membro 2');

    // Ninguém edita o comentário de outra pessoa, nem o OWNER.
    await expectProblem(
      await apiWrite(m.page, 'PATCH', `/api/comments/${ownersComment.id}`, { body: 'x', version: ownersComment.version }),
      403,
      'auth.forbidden',
    );
    await expectProblem(
      await apiWrite(a.page, 'PATCH', `/api/comments/${membersComment.id}`, { body: 'x', version: membersComment.version }),
      403,
      'auth.forbidden',
    );
    // MEMBER não apaga o de outra pessoa.
    await expectProblem(await apiWrite(m.page, 'DELETE', `/api/comments/${ownersComment.id}`), 403, 'auth.forbidden');
    // OWNER e ADMIN apagam o de qualquer um; o autor apaga o próprio.
    expect((await apiWrite(a.page, 'DELETE', `/api/comments/${membersComment.id}`)).status()).toBe(204);
    expect((await apiWrite(adm.page, 'DELETE', `/api/comments/${ownersComment.id}`)).status()).toBe(204);
    expect((await apiWrite(m.page, 'DELETE', `/api/comments/${membersSecond.id}`)).status()).toBe(204);
    expect(await listCommentsApi(a.page, task.id)).toEqual([]);

    // Apagado não existe mais.
    await expectProblem(await apiWrite(a.page, 'DELETE', `/api/comments/${membersComment.id}`), 404);

    for (const actor of [a, m, adm]) await actor.context.close();
  });
});

test.describe('regras da API de anexos (fase 3)', () => {
  test('limite exato de 25 MB passa; vazio dá 400; nome sem diretórios; ordem; contador e histórico', async ({
    browser,
  }) => {
    const { a, board } = await setup(browser, 'attach-api');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E anexos' });

    // Exatamente 25 MB é aceito (o limite do multipart precisa considerar o overhead do corpo).
    const exact = await uploadOkApi(a.page, task.id, {
      name: 'e2e-25mb.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc(MAX_ATTACHMENT_BYTES, 7),
    });
    expect(exact.size).toBe(MAX_ATTACHMENT_BYTES);

    await expectProblem(
      await uploadApi(a.page, task.id, { name: 'vazio.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) }),
      400,
      'attachment.empty',
    );

    // O nome enviado nunca vira caminho: sem diretórios nem caracteres de controle.
    const traversal = await uploadOkApi(a.page, task.id, textFile('../../etc/passwd', 'x'));
    expect(traversal.fileName).not.toMatch(/[\\/]/);
    expect(traversal.fileName).not.toContain('..');
    const windows = await uploadOkApi(a.page, task.id, textFile('..\\..\\windows\\win.ini', 'x'));
    expect(windows.fileName).not.toMatch(/[\\/]/);
    const control = await uploadOkApi(a.page, task.id, textFile('nome\u0007com\u001bcontrole.txt', 'x'));
    expect(control.fileName).not.toMatch(/[\u0000-\u001f\u007f]/);
    const longName = await uploadOkApi(a.page, task.id, textFile(`${'a'.repeat(300)}.txt`, 'x'));
    expect(longName.fileName.length).toBeLessThanOrEqual(255);

    // Do mais novo para o mais antigo.
    const list = await listAttachmentsApi(a.page, task.id);
    expect(list.map((x) => x.id)).toEqual([longName.id, control.id, windows.id, traversal.id, exact.id]);
    expect((await getTaskApi(a.page, task.id)).attachmentCount).toBe(5);

    // Histórico: adicionado (old null) e removido (new null), com foto do nome.
    expect((await apiWrite(a.page, 'DELETE', `/api/attachments/${traversal.id}`)).status()).toBe(204);
    await expectProblem(await a.page.request.get(`/api/attachments/${traversal.id}/content`), 404);
    const history = (await historyApi(a.page, task.id)).filter((h) => h.field === 'attachment');
    expect(history[0]).toMatchObject({ oldValue: { id: traversal.id, fileName: traversal.fileName }, newValue: null });
    expect(history).toContainEqual(
      expect.objectContaining({ oldValue: null, newValue: { id: exact.id, fileName: 'e2e-25mb.bin' } }),
    );
    expect((await getTaskApi(a.page, task.id)).attachmentCount).toBe(4);

    await a.context.close();
  });

  test('download seguro: attachment, filename*, nosniff, CSP sandbox e Content-Type só da lista segura', async ({
    browser,
  }) => {
    const { a, board } = await setup(browser, 'attach-headers');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E download' });

    const html = await uploadOkApi(a.page, task.id, textFile('página ção.html', '<script>alert(1)</script>', 'text/html'));
    const svg = await uploadOkApi(
      a.page,
      task.id,
      textFile('imagem.svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', 'image/svg+xml'),
    );
    const png = await uploadOkApi(a.page, task.id, {
      name: 'pixel.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
    });
    const txt = await uploadOkApi(a.page, task.id, textFile('nota.txt', 'olá'));

    const check = async (id: string, expectedType: string, expectedName: string) => {
      const res = await a.page.request.get(`/api/attachments/${id}/content`);
      expect(res.status()).toBe(200);
      const h = res.headers();
      expect(h['content-type']).toContain(expectedType);
      expect(h['x-content-type-options']).toBe('nosniff');
      expect(h['content-security-policy']).toMatch(/(^|;)\s*sandbox/);
      expect(h['content-disposition']).toMatch(/^attachment\s*;/i);
      expect(h['content-disposition']).toContain(`filename*=UTF-8''${encodeRfc5987(expectedName)}`);
      return res;
    };

    // Fora da lista segura: application/octet-stream, nunca text/html nem svg.
    const htmlRes = await check(html.id, 'application/octet-stream', html.fileName);
    expect(await htmlRes.text()).toBe('<script>alert(1)</script>');
    await check(svg.id, 'application/octet-stream', 'imagem.svg');
    // Na lista segura: repassa.
    await check(png.id, 'image/png', 'pixel.png');
    await check(txt.id, 'text/plain', 'nota.txt');

    // Mesmo com Content-Type mentiroso no upload ("image/png" com HTML dentro), o arquivo
    // sai como attachment + nosniff + sandbox, então não executa na origem da SPA.
    const disguised = await uploadOkApi(a.page, task.id, textFile('falso.png', '<script>alert(1)</script>', 'image/png'));
    await check(disguised.id, 'image/png', 'falso.png');

    await a.context.close();
  });

  test('máximo de 100 anexos por tarefa (409 attachment.limit_reached)', async ({ browser }) => {
    test.slow();
    const { a, board } = await setup(browser, 'attach-limit');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E 100 anexos' });
    for (let i = 0; i < 100; i += 10) {
      await Promise.all(
        Array.from({ length: 10 }, (_, j) => uploadOkApi(a.page, task.id, textFile(`f${i + j}.txt`, `${i + j}`))),
      );
    }
    await expectProblem(await uploadApi(a.page, task.id, textFile('f100.txt', '100')), 409, 'attachment.limit_reached');
    expect((await listAttachmentsApi(a.page, task.id)).length).toBe(100);
    await a.context.close();
  });

  test('permissões de remoção e limpeza dos arquivos ao excluir tarefa, pai e quadro', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'attach-perms');
    const m = await newActor(browser, 'attach-perms-member', usedEmails);
    await joinTeam(a, m, team.id, 'MEMBER');
    const task = await createTaskApi(a.page, board.id, { title: 'E2E anexos e permissões' });

    const ownersFile = await uploadOkApi(a.page, task.id, textFile('dono.txt', 'dono'));
    const membersFile = await uploadOkApi(m.page, task.id, textFile('membro.txt', 'membro'));
    // Todo membro baixa.
    expect(await (await m.page.request.get(`/api/attachments/${ownersFile.id}/content`)).text()).toBe('dono');

    await expectProblem(await apiWrite(m.page, 'DELETE', `/api/attachments/${ownersFile.id}`), 403, 'auth.forbidden');
    expect((await apiWrite(a.page, 'DELETE', `/api/attachments/${membersFile.id}`)).status()).toBe(204);
    await expectFileGone(task.id, membersFile.id);

    // Excluir a tarefa pai apaga as subtarefas e os arquivos de todas (listener de TaskDeleted).
    const sub = await createSubtaskApi(a.page, board.id, task.id, { title: 'E2E sub com anexo' });
    const subFile = await uploadOkApi(a.page, sub.id, textFile('sub.txt', 'sub'));
    expectFileExists(sub.id, subFile.id);
    expect((await apiWrite(a.page, 'DELETE', `/api/tasks/${task.id}`)).status()).toBe(204);
    await expectProblem(await a.page.request.get(`/api/tasks/${sub.id}`), 404);
    await expectProblem(await a.page.request.get(`/api/attachments/${ownersFile.id}/content`), 404);
    await expectProblem(await a.page.request.get(`/api/attachments/${subFile.id}/content`), 404);
    await expect.poll(() => taskDirExists(task.id)).toBe(false);
    await expect.poll(() => taskDirExists(sub.id)).toBe(false);

    // Excluir o quadro também limpa o disco.
    const other = await createTaskApi(a.page, board.id, { title: 'E2E no quadro' });
    const otherFile = await uploadOkApi(a.page, other.id, textFile('quadro.txt', 'quadro'));
    expectFileExists(other.id, otherFile.id);
    expect((await apiWrite(a.page, 'DELETE', `/api/boards/${board.id}`)).status()).toBe(204);
    await expectProblem(await a.page.request.get(`/api/attachments/${otherFile.id}/content`), 404);
    await expect.poll(() => taskDirExists(other.id)).toBe(false);

    await a.context.close();
    await m.context.close();
  });
});

test.describe('regras da API de subtarefas e histórico (fase 3)', () => {
  test('pai inválido, um nível só, ordem por number, parentId imutável e contadores', async ({ browser }) => {
    const { a, team, board } = await setup(browser, 'subtasks-api');
    const done = statusByCategory(board, 'DONE');
    const parent = await createTaskApi(a.page, board.id, { title: 'E2E pai' });
    const s1 = await createSubtaskApi(a.page, board.id, parent.id, { title: 'E2E s1' });
    const s2 = await createSubtaskApi(a.page, board.id, parent.id, { title: 'E2E s2', statusId: done.id });
    expect(s1.parentId).toBe(parent.id);

    // Subtarefa de subtarefa, pai de outro quadro da mesma equipe e pai inexistente: 400.
    await expectProblem(
      await apiWrite(a.page, 'POST', `/api/boards/${board.id}/tasks`, { title: 'x', parentId: s1.id }),
      400,
      'task.invalid_parent',
    );
    const otherBoard = await createBoardApi(a.page, team.id, 'E2E outro quadro');
    await expectProblem(
      await apiWrite(a.page, 'POST', `/api/boards/${otherBoard.id}/tasks`, { title: 'x', parentId: parent.id }),
      400,
      'task.invalid_parent',
    );
    await expectProblem(
      await apiWrite(a.page, 'POST', `/api/boards/${board.id}/tasks`, {
        title: 'x',
        parentId: '0190a000-0000-7000-8000-000000000000',
      }),
      400,
      'task.invalid_parent',
    );

    // Ordenadas por number; aparecem na lista do quadro como tarefas normais.
    expect((await listSubtasksApi(a.page, parent.id)).map((s) => s.id)).toEqual([s1.id, s2.id]);
    const all = (await listTasksApi(a.page, board.id)) as TaskSummaryV3[];
    expect(all.map((t) => t.id)).toEqual(expect.arrayContaining([s1.id, s2.id]));
    const parentSummary = all.find((t) => t.id === parent.id)!;
    expect(parentSummary).toMatchObject({ parentId: null, subtaskCount: 2, subtaskDoneCount: 1 });
    // parentNumber vem no resumo: o card mostra "↳ #<pai>" mesmo com o pai escondido por filtro.
    expect(all.find((t) => t.id === s1.id)).toMatchObject({ parentId: parent.id, parentNumber: parent.number });
    expect(parentSummary.parentNumber).toBeNull();
    const filtered = (await listTasksApi(a.page, board.id, `?status=${done.id}`)) as TaskSummaryV3[];
    expect(filtered.map((t) => [t.id, t.parentNumber])).toEqual([[s2.id, parent.number]]);

    const detail = await getTaskApi(a.page, s1.id);
    expect(detail.parent).toEqual({ id: parent.id, number: parent.number, title: 'E2E pai' });

    // parentId não muda depois da criação.
    const res = await apiWrite(a.page, 'PATCH', `/api/tasks/${s1.id}`, { parentId: null, title: 'E2E s1b', version: s1.version });
    expect([200, 400]).toContain(res.status());
    expect((await getTaskApi(a.page, s1.id)).parentId).toBe(parent.id);

    // Excluir o pai exclui as subtarefas.
    expect((await apiWrite(a.page, 'DELETE', `/api/tasks/${parent.id}`)).status()).toBe(204);
    await expectProblem(await a.page.request.get(`/api/tasks/${s1.id}`), 404);
    await expectProblem(await a.page.request.get(`/api/tasks/${s2.id}`), 404);
    await a.context.close();
  });

  test('move sem vizinhos vai para o fim da coluna de destino', async ({ browser }) => {
    const { a, board } = await setup(browser, 'move-end');
    const todo = statusByCategory(board, 'TODO');
    const doing = statusByCategory(board, 'IN_PROGRESS');
    await createTaskApi(a.page, board.id, { title: 'E2E d1', statusId: doing.id });
    await createTaskApi(a.page, board.id, { title: 'E2E d2', statusId: doing.id });
    const mover = await createTaskApi(a.page, board.id, { title: 'E2E vai pro fim', statusId: todo.id });

    await expectJson(await apiWrite(a.page, 'POST', `/api/tasks/${mover.id}/move`, { statusId: doing.id }), 200);
    expect((await listTasksApi(a.page, board.id)).filter((t) => t.statusId === doing.id).map((t) => t.title)).toEqual([
      'E2E d1',
      'E2E d2',
      'E2E vai pro fim',
    ]);
    await a.context.close();
  });

  test('move com vizinho único: só after se for o último, só before se for o primeiro', async ({ browser }) => {
    const { a, board } = await setup(browser, 'move-single');
    const todo = statusByCategory(board, 'TODO');
    const doing = statusByCategory(board, 'IN_PROGRESS');
    const d1 = await createTaskApi(a.page, board.id, { title: 'E2E d1', statusId: doing.id });
    const d2 = await createTaskApi(a.page, board.id, { title: 'E2E d2', statusId: doing.id });
    const x = await createTaskApi(a.page, board.id, { title: 'E2E x', statusId: todo.id });
    const y = await createTaskApi(a.page, board.id, { title: 'E2E y', statusId: todo.id });
    const order = async () =>
      (await listTasksApi(a.page, board.id)).filter((t) => t.statusId === doing.id).map((t) => t.title);
    const move = (id: string, body: Record<string, unknown>) =>
      apiWrite(a.page, 'POST', `/api/tasks/${id}/move`, { statusId: doing.id, ...body });

    // Só afterTaskId = último da coluna → vai para o fim.
    await expectJson(await move(x.id, { afterTaskId: d2.id }), 200);
    expect(await order()).toEqual(['E2E d1', 'E2E d2', 'E2E x']);
    // Só beforeTaskId = primeiro da coluna → vai para o topo.
    await expectJson(await move(y.id, { beforeTaskId: d1.id }), 200);
    expect(await order()).toEqual(['E2E y', 'E2E d1', 'E2E d2', 'E2E x']);

    // Só afterTaskId que não é o último, ou só beforeTaskId que não é o primeiro → 400.
    await expectProblem(await move(y.id, { afterTaskId: d1.id }), 400, 'task.invalid_position');
    await expectProblem(await move(x.id, { beforeTaskId: d2.id }), 400, 'task.invalid_position');
    // Dois vizinhos que não estão lado a lado → 400.
    await expectProblem(await move(x.id, { afterTaskId: y.id, beforeTaskId: d2.id }), 400, 'task.invalid_position');
    // Nada mudou com as recusas.
    expect(await order()).toEqual(['E2E y', 'E2E d1', 'E2E d2', 'E2E x']);

    // Na mesma coluna: subir o último para o topo só com before.
    await expectJson(await move(x.id, { beforeTaskId: y.id }), 200);
    expect(await order()).toEqual(['E2E x', 'E2E y', 'E2E d1', 'E2E d2']);
    await a.context.close();
  });

  test('histórico: foto do momento, mais novo primeiro, sem reordenação na mesma coluna', async ({ browser }) => {
    const { a, board } = await setup(browser, 'history-api');
    const me = (await (await a.page.request.get('/api/me')).json()) as { id: string; name: string };
    const todo = statusByCategory(board, 'TODO');
    const doing = statusByCategory(board, 'IN_PROGRESS');
    const label = await expectJson<{ id: string; name: string; color: string }>(
      await apiWrite(a.page, 'POST', `/api/boards/${board.id}/labels`, { name: 'E2E bug', color: 'red' }),
      201,
    );
    const above = await createTaskApi(a.page, board.id, { title: 'E2E vizinha 1', statusId: todo.id });
    const below = await createTaskApi(a.page, board.id, { title: 'E2E vizinha 2', statusId: todo.id });
    let task = (await createTaskApi(a.page, board.id, {
      title: 'E2E histórico',
      statusId: todo.id,
      priority: 'MEDIUM',
    })) as unknown as TaskDetail;

    const patch = async (body: Record<string, unknown>) => {
      task = await expectJson<TaskDetail>(
        await apiWrite(a.page, 'PATCH', `/api/tasks/${task.id}`, { ...body, version: task.version }),
        200,
      );
    };
    await patch({ title: 'E2E histórico 2' });
    await patch({ priority: 'HIGH' });
    await patch({ dueDate: '2030-02-01' });
    await patch({ assigneeId: me.id });
    await patch({ labelIds: [label.id] });
    await patch({ description: 'desc' });

    // Reordenar na mesma coluna (entre as vizinhas): sem entrada. Mudar de coluna: entrada de status.
    await expectJson(
      await apiWrite(a.page, 'POST', `/api/tasks/${task.id}/move`, {
        statusId: todo.id,
        afterTaskId: above.id,
        beforeTaskId: below.id,
      }),
      200,
    );
    const before = await historyApi(a.page, task.id);
    await expectJson(await apiWrite(a.page, 'POST', `/api/tasks/${task.id}/move`, { statusId: doing.id }), 200);

    // Renomear o status depois não altera o histórico.
    const doingNow = (await getBoardApi(a.page, board.id)).statuses.find((s) => s.id === doing.id)!;
    await expectJson(
      await apiWrite(a.page, 'PATCH', `/api/statuses/${doing.id}`, { name: 'E2E renomeado', version: doingNow.version }),
      200,
    );

    const history = await historyApi(a.page, task.id);
    expect(history.length).toBe(before.length + 1);
    expect(history.map((h) => h.field)).toEqual([
      'status',
      'description',
      'labels',
      'assignee',
      'dueDate',
      'priority',
      'title',
      'created',
    ]);
    const byField = Object.fromEntries(history.map((h) => [h.field, h]));
    expect(byField.status).toMatchObject({
      oldValue: { id: todo.id, name: 'A fazer' },
      newValue: { id: doing.id, name: 'Em andamento' },
    });
    expect(byField.description).toMatchObject({ oldValue: null, newValue: 'desc' });
    expect(byField.labels).toMatchObject({ oldValue: [], newValue: [{ id: label.id, name: 'E2E bug', color: 'red' }] });
    expect(byField.assignee).toMatchObject({ oldValue: null, newValue: { id: me.id, name: me.name } });
    expect(byField.dueDate).toMatchObject({ oldValue: null, newValue: '2030-02-01' });
    expect(byField.priority).toMatchObject({ oldValue: 'MEDIUM', newValue: 'HIGH' });
    expect(byField.title).toMatchObject({ oldValue: 'E2E histórico', newValue: 'E2E histórico 2' });
    expect(byField.created).toMatchObject({ oldValue: null, newValue: null });
    for (const h of history) expect(h.actor.id).toBe(me.id);
    const times = history.map((h) => Date.parse(h.at));
    expect([...times].sort((x, y) => y - x)).toEqual(times);

    // PATCH sem mudança real não grava entrada (os moves subiram a versão: relê antes).
    task = await getTaskApi(a.page, task.id);
    await patch({ priority: 'HIGH' });
    expect((await historyApi(a.page, task.id)).length).toBe(history.length);

    await a.context.close();
  });
});

// ---------- utilitários ----------

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function diskChecksEnabled(): boolean {
  return existsSync(ATTACHMENTS_DIR);
}

function taskDirExists(taskId: string): boolean {
  if (!diskChecksEnabled()) return false;
  return existsSync(path.join(ATTACHMENTS_DIR, 'tasks', taskId));
}

function expectFileExists(taskId: string, attachmentId: string): void {
  if (!diskChecksEnabled()) return;
  expect(existsSync(path.join(ATTACHMENTS_DIR, 'tasks', taskId, attachmentId)), 'arquivo deveria estar no disco').toBe(true);
}

async function expectFileGone(taskId: string, attachmentId: string): Promise<void> {
  if (!diskChecksEnabled()) return;
  // Apagado depois do commit: pode levar um instante.
  await expect
    .poll(() => existsSync(path.join(ATTACHMENTS_DIR, 'tasks', taskId, attachmentId)), {
      message: 'arquivo removido deveria sair do disco',
    })
    .toBe(false);
}

/**
 * Confirma o diálogo de exclusão, se houver. O painel da tarefa também é um `dialog`,
 * então o de confirmação é o que não tem as abas de atividade.
 */
async function confirmIfAsked(page: Page): Promise<void> {
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog').filter({ hasNot: page.getByRole('tab') }));
  const appeared = await dialog
    .first()
    .waitFor({ state: 'visible', timeout: 1500 })
    .then(() => true)
    .catch(() => false);
  if (appeared) {
    await dialog.first().getByRole('button', { name: /^(excluir|apagar|remover|confirmar|delete|remove|confirm)/i }).click();
  }
}
