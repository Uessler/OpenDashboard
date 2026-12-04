import { expect, test, type Browser } from '@playwright/test';
import { joinTeam, newActor, type Actor } from '../support/actors';
import { apiWrite, expectJson, expectProblem, type Team } from '../support/api';
import {
  createBoardApi,
  createTaskApi,
  createTeamApi,
  getBoardApi,
  listTasksApi,
  statusByCategory,
  type Board,
} from '../support/boards';
import { addCommentApi, createSubtaskApi, textFile, uploadOkApi } from '../support/details';
import {
  HOOK_RX,
  addHookApi,
  createTaskWithHooks,
  createTaskWithHooksOk,
  listHooksApi,
  me,
  patchHookApi,
  setLocale,
  subjectKey,
  taskLink,
  type HookInput,
} from '../support/hooks';
import { deleteMessagesTo, messagesTo, waitForMessageCount } from '../support/mailpit';

// Fase 4: hooks de notificação (docs/03-plano-de-implementacao.md, "E2E [L]").
//
// O job de envio roda a cada 5 s: as esperas são polling no Mailpit, nunca sleep fixo.
// Para provar que algo NÃO dispara, o teste faz a ação, depois uma ação que dispara, e
// confere que só o e-mail da segunda chegou (waitForMessageCount falha se chegar a mais).

const usedEmails: string[] = [];

interface Ctx {
  a: Actor;
  aId: string;
  team: Team;
  board: Board;
}

async function setup(browser: Browser, label: string, locale: 'pt-BR' | 'en' = 'pt-BR'): Promise<Ctx> {
  const a = await newActor(browser, label, usedEmails);
  await setLocale(a.page, locale);
  const team = await createTeamApi(a.page, `E2E ${label} ${Date.now()}`);
  const board = await createBoardApi(a.page, team.id, `E2E Quadro ${label}`);
  return { a, aId: (await me(a.page)).id, team, board };
}

async function member(
  browser: Browser,
  ctx: Ctx,
  label: string,
  locale: 'pt-BR' | 'en' = 'pt-BR',
  role: 'MEMBER' | 'ADMIN' = 'MEMBER',
): Promise<Actor & { id: string }> {
  const actor = await newActor(browser, label, usedEmails);
  await joinTeam(ctx.a, actor, ctx.team.id, role);
  await setLocale(actor.page, locale);
  return { ...actor, id: (await me(actor.page)).id };
}

function uniqueTitle(label: string): string {
  return `E2E ${label} ${Date.now().toString(36)}`;
}

async function move(actor: Actor, taskId: string, body: Record<string, unknown>): Promise<void> {
  await expectJson(await apiWrite(actor.page, 'POST', `/api/tasks/${taskId}/move`, body), 200);
}

async function patchTask(actor: Actor, taskId: string, body: Record<string, unknown>): Promise<void> {
  const current = await expectJson<{ version: number }>(await actor.page.request.get(`/api/tasks/${taskId}`), 200);
  await expectJson(await apiWrite(actor.page, 'PATCH', `/api/tasks/${taskId}`, { ...body, version: current.version }), 200);
}

test.afterAll(async () => {
  await deleteMessagesTo(usedEmails);
});

// =====================================================================
// Entrega
// =====================================================================

test.describe('entrega de notificações (fase 4)', () => {
  test('movida para Concluído: um e-mail para A e para B, no idioma de cada um, com o link certo', async ({ browser }) => {
    const ctx = await setup(browser, 'hook-done', 'pt-BR');
    const { a, aId, team, board } = ctx;
    const b = await member(browser, ctx, 'hook-done-b', 'en');
    const todo = statusByCategory(board, 'TODO');
    const done = statusByCategory(board, 'DONE');

    // Dois hooks batem para A (status-alvo e qualquer mudança): mesmo assim, 1 e-mail por evento.
    const task = await createTaskWithHooksOk(a.page, board.id, {
      title: uniqueTitle('entrega'),
      statusId: todo.id,
      hooks: [
        { trigger: 'STATUS_CHANGED_TO', targetStatusId: done.id, recipientIds: [aId, b.id] },
        { trigger: 'ANY_CHANGE', recipientIds: [aId] },
      ],
    });
    const key = subjectKey(task);
    const link = taskLink(team.id, board.id, task.id);

    await move(a, task.id, { statusId: done.id });

    const [toA] = await waitForMessageCount(a.user.email, key, 1);
    const [toB] = await waitForMessageCount(b.user.email, key, 1);

    // Um e-mail por pessoa (sem CC entre destinatários).
    expect(toA!.To.map((t) => t.Address)).toEqual([a.user.email]);
    expect(toB!.To.map((t) => t.Address)).toEqual([b.user.email]);

    // Idioma do destinatário: A em pt-BR, B em en. O nome do status é o do quadro.
    expect(toA!.Subject).toContain(a.user.name);
    expect(toA!.Subject).toMatch(/moveu para Concluído/);
    expect(toB!.Subject).toMatch(/moved to Concluído/i);
    expect(toB!.Subject).not.toMatch(/moveu/);

    for (const msg of [toA!, toB!]) {
      expect(msg.Subject).not.toMatch(/[\r\n]/);
      // Link para o painel da tarefa, nas duas partes.
      expect(msg.Text).toContain(link);
      expect(msg.HTML).toContain(link);
      // Quadro, quem mudou, quando (com "UTC") e o "antes → depois" do status.
      expect(msg.Text).toContain(board.name);
      expect(msg.Text).toContain(a.user.name);
      expect(msg.Text).toMatch(/UTC/);
      expect(msg.Text).toMatch(/A fazer[\s\S]*Concluído/);
    }

    // Voltar para "A fazer" não bate o status-alvo (só o ANY_CHANGE de A); voltar para
    // Concluído dispara de novo. B fica com 2 (nada do meio), A com 3 (um por evento).
    await move(a, task.id, { statusId: todo.id });
    await move(a, task.id, { statusId: done.id });
    await waitForMessageCount(b.user.email, key, 2);
    await waitForMessageCount(a.user.email, key, 3);

    await a.context.close();
    await b.context.close();
  });

  test('ANY_CHANGE: prioridade e comentário disparam; reordenar, editar ou apagar comentário não; HTML escapado', async ({
    browser,
  }) => {
    const { a, aId, board } = await setup(browser, 'hook-any', 'pt-BR');
    const todo = statusByCategory(board, 'TODO');

    // Título com HTML: no assunto vai como texto; no corpo HTML tem que sair escapado.
    const title = `E2E <b>negrito</b> & "aspas" ${Date.now().toString(36)}`;
    const task = await createTaskWithHooksOk(a.page, board.id, {
      title,
      statusId: todo.id,
      priority: 'MEDIUM',
      hooks: [{ trigger: 'ANY_CHANGE', recipientIds: [aId] }],
    });
    const t2 = await createTaskApi(a.page, board.id, { title: 'E2E vizinha 1', statusId: todo.id });
    const t3 = await createTaskApi(a.page, board.id, { title: 'E2E vizinha 2', statusId: todo.id });
    const key = subjectKey(task);

    // 1) Reordenar na mesma coluna: não dispara.
    await move(a, task.id, { statusId: todo.id, afterTaskId: t2.id, beforeTaskId: t3.id });

    // 2) Prioridade + descrição: dispara um e-mail; a descrição aparece só como "alterada".
    await patchTask(a, task.id, { priority: 'HIGH', description: 'texto secreto da descrição' });
    let msgs = await waitForMessageCount(a.user.email, key, 1);
    const changed = msgs[0]!;
    expect(changed.Subject).toMatch(/alterou 2 campos/);
    expect(changed.Text).toMatch(/Média[\s\S]*Alta/);
    expect(changed.Text).toMatch(/descrição alterada/i);
    expect(changed.Text).not.toContain('texto secreto');
    expect(changed.HTML).not.toContain('texto secreto');
    // Escape do título no HTML.
    expect(changed.HTML).not.toContain('<b>negrito</b>');
    expect(changed.HTML).toContain('&lt;b&gt;negrito&lt;/b&gt;');

    // 3) Comentário: dispara; trecho de até 500 caracteres, escapado.
    const comment = await addCommentApi(
      a.page,
      task.id,
      `<img src=x onerror=alert(1)> início ${'x'.repeat(600)} FIM_DO_COMENTARIO`,
    );
    msgs = await waitForMessageCount(a.user.email, key, 2);
    const commented = msgs[0]!;
    expect(commented.Subject).toMatch(/comentou/);
    expect(commented.HTML).not.toContain('<img src=x');
    expect(commented.HTML).toContain('&lt;img src=x');
    expect(commented.Text).toContain('início');
    expect(commented.Text).not.toContain('FIM_DO_COMENTARIO');
    expect(commented.HTML).not.toContain('FIM_DO_COMENTARIO');

    // 4) Editar e apagar comentário, e reordenar de novo: nada.
    const edited = await expectJson<{ version: number }>(
      await apiWrite(a.page, 'PATCH', `/api/comments/${comment.id}`, { body: 'editado', version: comment.version }),
      200,
    );
    expect(edited.version).toBeGreaterThan(comment.version);
    expect((await apiWrite(a.page, 'DELETE', `/api/comments/${comment.id}`)).status()).toBe(204);
    await move(a, task.id, { statusId: todo.id, afterTaskId: t3.id });

    // 5) Anexar: dispara. Contar 3 prova que o passo 4 não gerou e-mail.
    const attachment = await uploadOkApi(a.page, task.id, textFile('relatorio.txt', 'conteúdo'));
    msgs = await waitForMessageCount(a.user.email, key, 3);
    expect(msgs[0]!.Subject).toMatch(/anexou relatorio\.txt/);

    // 6) Remover o anexo também dispara.
    expect((await apiWrite(a.page, 'DELETE', `/api/attachments/${attachment.id}`)).status()).toBe(204);
    msgs = await waitForMessageCount(a.user.email, key, 4);
    expect(msgs[0]!.Text).toContain('relatorio.txt');

    await a.context.close();
  });

  test('destinatário removido da equipe deixa de receber (e volta a receber ao voltar)', async ({ browser }) => {
    const ctx = await setup(browser, 'hook-removed');
    const { a, aId, team, board } = ctx;
    const b = await member(browser, ctx, 'hook-removed-b');
    const task = await createTaskWithHooksOk(a.page, board.id, {
      title: uniqueTitle('removido'),
      hooks: [{ trigger: 'ANY_CHANGE', recipientIds: [aId, b.id] }],
    });
    const key = subjectKey(task);

    expect((await apiWrite(a.page, 'DELETE', `/api/teams/${team.id}/members/${b.id}`)).status()).toBe(204);

    // Continua na lista, marcado como fora da equipe; não pode entrar num hook novo.
    const [hook] = await listHooksApi(a.page, task.id);
    expect(hook!.recipients.find((r) => r.userId === b.id)).toMatchObject({ isMember: false });
    expect(hook!.recipients.find((r) => r.userId === aId)).toMatchObject({ isMember: true });
    await expectProblem(
      await apiWrite(a.page, 'POST', `/api/tasks/${task.id}/hooks`, { trigger: 'ANY_CHANGE', recipientIds: [b.id] }),
      400,
      'hook.recipient_not_member',
    );

    // Evento 1: só A recebe.
    await patchTask(a, task.id, { priority: 'HIGH' });
    await waitForMessageCount(a.user.email, key, 1);
    expect(await messagesTo(b.user.email, key)).toHaveLength(0);

    // B volta para a equipe; o evento 2 chega para os dois. B fica com 1: o evento 1 foi
    // descartado (SKIPPED), não atrasado.
    // Apaga o convite antigo do Mailpit para o joinTeam ler o novo.
    await deleteMessagesTo([b.user.email]);
    await joinTeam(a, b, team.id);
    await patchTask(a, task.id, { priority: 'LOW' });
    await waitForMessageCount(a.user.email, key, 2);
    const toB = await waitForMessageCount(b.user.email, key, 1);
    expect(toB[0]!.Text).toMatch(/Alta[\s\S]*Baixa/);

    await a.context.close();
    await b.context.close();
  });

  test('não disparam: hook inativo, mudança na subtarefa; o hook continua após o criador sair da equipe', async ({
    browser,
  }) => {
    const ctx = await setup(browser, 'hook-quiet');
    const { a, aId, team, board } = ctx;
    const m = await member(browser, ctx, 'hook-quiet-creator');

    // M é o criador; A é o destinatário.
    const parent = await createTaskWithHooksOk(m.page, board.id, {
      title: uniqueTitle('quieto'),
      hooks: [{ trigger: 'ANY_CHANGE', recipientIds: [aId] }],
    });
    const key = subjectKey(parent);
    const [hook] = await listHooksApi(m.page, parent.id);

    // Subtarefa: criar e mudar não dispara os hooks do pai.
    const sub = await createSubtaskApi(m.page, board.id, parent.id, { title: 'E2E sub quieta' });
    await patchTask(m, sub.id, { priority: 'URGENT' });

    // Hook inativo não dispara.
    const inactive = await patchHookApi(m.page, hook!, { active: false });
    expect(inactive.active).toBe(false);
    await patchTask(m, parent.id, { priority: 'HIGH' });
    await patchHookApi(m.page, inactive, { active: true });

    // O criador sai da equipe; a mudança de A (o próprio destinatário) dispara.
    expect((await apiWrite(m.page, 'DELETE', `/api/teams/${team.id}/members/${m.id}`)).status()).toBe(204);
    await patchTask(a, parent.id, { title: `${parent.title} 2` });
    const msgs = await waitForMessageCount(a.user.email, key, 1);
    expect(msgs[0]!.Text).toContain(`${parent.title} 2`);

    await a.context.close();
    await m.context.close();
  });
});

// =====================================================================
// Permissões e isolamento
// =====================================================================

test.describe('permissões dos hooks (fase 4)', () => {
  test('só o criador: OWNER e membro recebem 403 hook.forbidden; outra equipe recebe 404; seção some no painel', async ({
    browser,
  }) => {
    const ctx = await setup(browser, 'hook-perms');
    const { a, team, board } = ctx;
    const m = await member(browser, ctx, 'hook-perms-creator');
    const adm = await member(browser, ctx, 'hook-perms-admin', 'pt-BR', 'ADMIN');
    const done = statusByCategory(board, 'DONE');

    const task = await createTaskWithHooksOk(m.page, board.id, {
      title: uniqueTitle('permissões'),
      hooks: [{ trigger: 'STATUS_CHANGED_TO', targetStatusId: done.id, recipientIds: [m.id] }],
    });
    const [hook] = await listHooksApi(m.page, task.id);
    const input: HookInput = { trigger: 'ANY_CHANGE', recipientIds: [m.id] };

    // OWNER e ADMIN não têm exceção.
    for (const other of [a, adm]) {
      const p = other.page;
      const forbidden = (r: Parameters<typeof expectProblem>[0]) => expectProblem(r, 403, 'hook.forbidden');
      await forbidden(await p.request.get(`/api/tasks/${task.id}/hooks`));
      await forbidden(await apiWrite(p, 'POST', `/api/tasks/${task.id}/hooks`, input));
      await forbidden(await apiWrite(p, 'PATCH', `/api/hooks/${hook!.id}`, { active: false, version: hook!.version }));
      await forbidden(await apiWrite(p, 'DELETE', `/api/hooks/${hook!.id}`));
    }

    // Quem não é membro: 404 em tudo, inclusive criar tarefa com hooks no quadro.
    const outsider = await newActor(browser, 'hook-perms-outsider', usedEmails);
    const op = outsider.page;
    const nf = (r: Parameters<typeof expectProblem>[0]) => expectProblem(r, 404, 'resource.not_found');
    await nf(await op.request.get(`/api/tasks/${task.id}/hooks`));
    await nf(await apiWrite(op, 'POST', `/api/tasks/${task.id}/hooks`, input));
    await nf(await apiWrite(op, 'PATCH', `/api/hooks/${hook!.id}`, { active: false, version: hook!.version }));
    await nf(await apiWrite(op, 'DELETE', `/api/hooks/${hook!.id}`));
    await nf(await createTaskWithHooks(op, board.id, { title: 'x', hooks: [input] }));

    // Nada mudou.
    expect(await listHooksApi(m.page, task.id)).toEqual([hook]);

    // Interface: o criador vê a seção "Notificações"; o OWNER não.
    const url = `/teams/${team.id}/boards/${board.id}?task=${task.id}`;
    await m.page.goto(url);
    const mPanel = m.page.getByRole('dialog');
    await expect(mPanel.getByRole('heading', { name: HOOK_RX.section })).toBeVisible();
    await a.page.goto(url);
    const aPanel = a.page.getByRole('dialog');
    await expect(aPanel.getByRole('heading', { name: /^(atividade|activity)$/i })).toBeVisible();
    await expect(aPanel.getByRole('heading', { name: HOOK_RX.section })).toHaveCount(0);

    for (const actor of [a, m, adm, outsider]) await actor.context.close();
  });
});

// =====================================================================
// Regras da API
// =====================================================================

test.describe('regras da API de hooks (fase 4)', () => {
  test('hook inválido no POST da tarefa recusa tudo, e a tarefa não aparece no quadro', async ({ browser }) => {
    const ctx = await setup(browser, 'hook-invalid');
    const { a, aId, team, board } = ctx;
    const done = statusByCategory(board, 'DONE');
    const otherBoard = await createBoardApi(a.page, team.id, 'E2E outro quadro');
    const foreignStatus = otherBoard.statuses[0]!.id;
    const outsider = await newActor(browser, 'hook-invalid-outsider', usedEmails);
    const outsiderId = (await me(outsider.page)).id;
    const valid: HookInput = { trigger: 'ANY_CHANGE', recipientIds: [aId] };
    const title = uniqueTitle('inválida');

    const cases: [HookInput[], number, string | undefined][] = [
      [[{ trigger: 'STATUS_CHANGED_TO', recipientIds: [aId] }], 400, 'hook.target_status_required'],
      [[{ trigger: 'STATUS_CHANGED_TO', targetStatusId: foreignStatus, recipientIds: [aId] }], 400, 'hook.invalid_status'],
      [[{ trigger: 'ANY_CHANGE', recipientIds: [outsiderId] }], 400, 'hook.recipient_not_member'],
      [[{ trigger: 'ANY_CHANGE', recipientIds: [] }], 400, undefined],
      [[{ trigger: 'ANY_CHANGE', recipientIds: [aId, aId] }], 400, undefined],
      // Um válido e um inválido: atômico, nada é criado.
      [[valid, { trigger: 'STATUS_CHANGED_TO', recipientIds: [aId] }], 400, 'hook.target_status_required'],
      [Array.from({ length: 11 }, () => valid), 409, 'hook.limit_reached'],
    ];
    for (const [hooks, status, code] of cases) {
      await expectProblem(await createTaskWithHooks(a.page, board.id, { title, hooks }), status, code);
    }
    // 51 destinatários (todos membros não é possível aqui, mas o tamanho é validado antes).
    await expectProblem(
      await createTaskWithHooks(a.page, board.id, {
        title,
        hooks: [{ trigger: 'ANY_CHANGE', recipientIds: Array.from({ length: 51 }, (_, i) => `0190a000-0000-7000-8000-${String(i).padStart(12, '0')}`) }],
      }),
      400,
    );

    expect((await listTasksApi(a.page, board.id)).map((t) => t.title)).not.toContain(title);
    await a.page.goto(`/teams/${team.id}/boards/${board.id}`);
    await expect(a.page.getByRole('region').first()).toBeVisible();
    await expect(a.page.getByText(title)).toHaveCount(0);

    // Com hooks válidos (status-alvo e 10 no total) a criação passa.
    const ok = await createTaskWithHooksOk(a.page, board.id, {
      title,
      hooks: [
        { trigger: 'STATUS_CHANGED_TO', targetStatusId: done.id, recipientIds: [aId] },
        ...Array.from({ length: 9 }, () => valid),
      ],
    });
    expect(await listHooksApi(a.page, ok.id)).toHaveLength(10);

    await a.context.close();
    await outsider.context.close();
  });

  test('CRUD: ordem, padrões, 409 de versão, limite de 10 e exclusão em cascata (status e tarefa)', async ({ browser }) => {
    const ctx = await setup(browser, 'hook-crud');
    const { a, aId, board } = ctx;
    const b = await member(browser, ctx, 'hook-crud-b');
    const done = statusByCategory(board, 'DONE');
    const task = await createTaskApi(a.page, board.id, { title: uniqueTitle('crud') });

    // ANY_CHANGE grava targetStatusId null; channel padrão EMAIL; ativo.
    const h1 = await addHookApi(a.page, task.id, { trigger: 'ANY_CHANGE', targetStatusId: done.id, recipientIds: [aId] });
    expect(h1).toMatchObject({ taskId: task.id, trigger: 'ANY_CHANGE', targetStatusId: null, channel: 'EMAIL', active: true });
    expect(h1.recipients).toEqual([expect.objectContaining({ userId: aId, name: a.user.name, isMember: true })]);
    const h2 = await addHookApi(a.page, task.id, {
      trigger: 'STATUS_CHANGED_TO',
      targetStatusId: done.id,
      recipientIds: [aId, b.id],
      channel: 'EMAIL',
    });
    expect((await listHooksApi(a.page, task.id)).map((h) => h.id)).toEqual([h1.id, h2.id]);

    // PATCH: troca destinatários e gatilho; versão antiga → 409.
    const h1b = await patchHookApi(a.page, h1, { recipientIds: [b.id] });
    expect(h1b.version).toBeGreaterThan(h1.version);
    expect(h1b.recipients.map((r) => r.userId)).toEqual([b.id]);
    await expectProblem(
      await apiWrite(a.page, 'PATCH', `/api/hooks/${h1.id}`, { active: false, version: h1.version }),
      409,
      'hook.version_conflict',
    );
    await expectProblem(
      await apiWrite(a.page, 'PATCH', `/api/hooks/${h1.id}`, { trigger: 'STATUS_CHANGED_TO', version: h1b.version }),
      400,
      'hook.target_status_required',
    );

    // Limite de 10 por tarefa.
    for (let i = 0; i < 8; i++) await addHookApi(a.page, task.id, { trigger: 'ANY_CHANGE', recipientIds: [aId] });
    await expectProblem(
      await apiWrite(a.page, 'POST', `/api/tasks/${task.id}/hooks`, { trigger: 'ANY_CHANGE', recipientIds: [aId] }),
      409,
      'hook.limit_reached',
    );
    expect((await apiWrite(a.page, 'DELETE', `/api/hooks/${h1.id}`)).status()).toBe(204);
    await expectProblem(await apiWrite(a.page, 'DELETE', `/api/hooks/${h1.id}`), 404);
    expect(await listHooksApi(a.page, task.id)).toHaveLength(9);

    // Excluir um status (vazio) exclui os hooks que apontam para ele.
    const review = await expectJson<{ id: string }>(
      await apiWrite(a.page, 'POST', `/api/boards/${board.id}/statuses`, { name: 'E2E Revisão', category: 'IN_PROGRESS' }),
      201,
    );
    const other = await createTaskApi(a.page, board.id, { title: uniqueTitle('status') });
    await addHookApi(a.page, other.id, { trigger: 'STATUS_CHANGED_TO', targetStatusId: review.id, recipientIds: [aId] });
    const keep = await addHookApi(a.page, other.id, { trigger: 'ANY_CHANGE', recipientIds: [aId] });
    expect((await apiWrite(a.page, 'DELETE', `/api/statuses/${review.id}`)).status()).toBe(204);
    expect((await listHooksApi(a.page, other.id)).map((h) => h.id)).toEqual([keep.id]);
    expect((await getBoardApi(a.page, board.id)).statuses.map((s) => s.id)).not.toContain(review.id);

    // Excluir a tarefa exclui os hooks.
    expect((await apiWrite(a.page, 'DELETE', `/api/tasks/${other.id}`)).status()).toBe(204);
    await expectProblem(await apiWrite(a.page, 'DELETE', `/api/hooks/${keep.id}`), 404);

    await a.context.close();
    await b.context.close();
  });
});

// =====================================================================
// Interface
// =====================================================================

test.describe('hooks na interface (fase 4)', () => {
  test('criar tarefa com hook pelo modal e gerenciar no painel (desativar, destinatário fora da equipe, remover)', async ({
    browser,
  }) => {
    const ctx = await setup(browser, 'hook-ui');
    const { a, aId, team, board } = ctx;
    const b = await member(browser, ctx, 'hook-ui-b');
    const done = statusByCategory(board, 'DONE');
    const title = uniqueTitle('modal');

    await a.page.goto(`/teams/${team.id}/boards/${board.id}`);
    await a.page.getByRole('button', { name: /^(nova tarefa|new task)$/i }).first().click();
    const modal = a.page.getByRole('dialog');
    await modal.getByRole('textbox', { name: /^(título|title)$/i }).fill(title);

    // Seção recolhível "Notificações": abre e adiciona um hook "Movida para o status… Concluído".
    await modal.getByRole('button', { name: /^(notificações|notifications)/i }).click();
    await modal.getByRole('button', { name: HOOK_RX.addHook }).click();
    await modal.getByRole('combobox', { name: HOOK_RX.trigger }).click();
    await a.page.getByRole('option', { name: HOOK_RX.triggerStatus }).click();
    await modal.getByRole('combobox', { name: HOOK_RX.targetStatus }).click();
    await a.page.getByRole('option', { name: /^(concluído|done)$/i }).click();
    // O próprio usuário vem pré-selecionado; adiciona B.
    await expect(modal.getByRole('checkbox', { name: new RegExp(a.user.name) })).toHaveAttribute('aria-checked', 'true');
    await modal.getByRole('checkbox', { name: new RegExp(b.user.name) }).click();

    const created = a.page.waitForResponse((r) => /\/api\/boards\/[^/]+\/tasks$/.test(r.url()) && r.request().method() === 'POST');
    await modal.getByRole('button', { name: /^(criar tarefa|create task)$/i }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    const task = (await response.json()) as { id: string };
    const [hook] = await listHooksApi(a.page, task.id);
    expect(hook).toMatchObject({ trigger: 'STATUS_CHANGED_TO', targetStatusId: done.id, active: true });
    expect(hook!.recipients.map((r) => r.userId).sort()).toEqual([aId, b.id].sort());

    // B sai da equipe: no painel aparece riscado, com a dica.
    expect((await apiWrite(a.page, 'DELETE', `/api/teams/${team.id}/members/${b.id}`)).status()).toBe(204);
    await a.page.goto(`/teams/${team.id}/boards/${board.id}?task=${task.id}`);
    const panel = a.page.getByRole('dialog');
    const section = panel.getByRole('region', { name: HOOK_RX.section });
    await expect(section.getByText(b.user.name)).toBeVisible();
    await expect(section.getByText(HOOK_RX.notMember).first()).toBeVisible();

    // Desativar e remover pelo painel.
    const patched = a.page.waitForResponse((r) => r.url().endsWith(`/api/hooks/${hook!.id}`) && r.request().method() === 'PATCH');
    await section.getByRole('switch').first().click();
    expect((await patched).status()).toBe(200);
    expect((await listHooksApi(a.page, task.id))[0]!.active).toBe(false);

    const removed = a.page.waitForResponse((r) => r.url().endsWith(`/api/hooks/${hook!.id}`) && r.request().method() === 'DELETE');
    await section.getByRole('button', { name: /^(remover|excluir|remove|delete)/i }).first().click();
    const confirm = a.page.getByRole('alertdialog').or(a.page.getByRole('dialog').filter({ hasNot: a.page.getByRole('tab') }));
    const asked = await confirm
      .first()
      .waitFor({ state: 'visible', timeout: 1500 })
      .then(() => true)
      .catch(() => false);
    if (asked) {
      await confirm.first().getByRole('button', { name: /^(remover|excluir|confirmar|remove|delete|confirm)/i }).click();
    }
    expect((await removed).status()).toBe(204);
    expect(await listHooksApi(a.page, task.id)).toEqual([]);

    await a.context.close();
    await b.context.close();
  });
});
