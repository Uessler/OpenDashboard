import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/locales/i18n';
import type { HomeActivity, HomeMyTask } from '../api/teamsApi';
import {
  coalesceHomeActivity,
  countMyTaskFilters,
  filterMyTasks,
  formatHomeActivityAction,
  formatHomeDueDate,
  getFirstName,
  groupMyTasks,
  hasMultipleBoards,
  resolveUndoMoveNeighbors,
} from './teamHome';

function makeTask(overrides: Partial<HomeMyTask> = {}): HomeMyTask {
  return {
    taskId: 't-1',
    taskNumber: 1,
    taskTitle: 'Tarefa',
    parentNumber: null,
    boardId: 'b-1',
    boardName: 'Sprint',
    statusId: 's-1',
    statusName: 'A fazer',
    started: false,
    priority: 'MEDIUM',
    dueDate: null,
    finishStatusId: 's-done',
    ...overrides,
  };
}

function makeActivity(overrides: Partial<HomeActivity> = {}): HomeActivity {
  return {
    id: 'act-1',
    kind: 'HISTORY',
    actor: { id: 'u-ana', name: 'Ana Silva', avatarUrl: null },
    at: '2026-12-10T12:00:00Z',
    taskId: 't-12',
    taskNumber: 12,
    taskTitle: 'Ajustar layout',
    boardId: 'b-1',
    boardName: 'Sprint',
    field: 'created',
    oldValue: null,
    newValue: null,
    ...overrides,
  };
}

describe('teamHome helpers', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
  });

  it('extracts first name cleanly', () => {
    expect(getFirstName('Ana Silva')).toBe('Ana');
    expect(getFirstName('  Beto  ')).toBe('Beto');
    expect(getFirstName('')).toBe('');
  });

  it('resolves adjacent undo move neighbors and falls back when neighbors disappear', () => {
    const colBC = [{ id: 'B' }, { id: 'C' }];
    // A was before B in [A, B, C]
    expect(resolveUndoMoveNeighbors(colBC, undefined, 'B')).toEqual({
      afterTaskId: undefined,
      beforeTaskId: 'B',
    });

    // B was between A and C in [A, B, C]
    const colAC = [{ id: 'A' }, { id: 'C' }];
    expect(resolveUndoMoveNeighbors(colAC, 'A', 'C')).toEqual({
      afterTaskId: 'A',
      beforeTaskId: 'C',
    });

    // C was after B in [A, B, C]
    const colAB = [{ id: 'A' }, { id: 'B' }];
    expect(resolveUndoMoveNeighbors(colAB, 'B', undefined)).toEqual({
      afterTaskId: 'B',
      beforeTaskId: undefined,
    });

    // Another card D inserted between A and C -> keeps valid adjacent pair after A
    const colADC = [{ id: 'A' }, { id: 'D' }, { id: 'C' }];
    expect(resolveUndoMoveNeighbors(colADC, 'A', 'C')).toEqual({
      afterTaskId: 'A',
      beforeTaskId: 'D',
    });

    // Saved neighbors gone -> fallback to empty (append)
    expect(resolveUndoMoveNeighbors([{ id: 'Z' }], 'A', 'C')).toEqual({});
    expect(resolveUndoMoveNeighbors(colBC, undefined, undefined)).toEqual({});
  });

  it('groups tasks into exactly one group by priority using local date rollover', () => {
    // Late local evening (23:45 on Dec 10) must still treat 2026-12-10 as today, NOT Dec 11 UTC
    const now = new Date(2026, 11, 10, 23, 45, 0);

    const tasks: HomeMyTask[] = [
      // Started + overdue -> ONLY in overdue
      makeTask({ taskId: 'overdue', dueDate: '2026-12-09', started: true }),
      // Started + due today -> ONLY in today
      makeTask({ taskId: 'today', dueDate: '2026-12-10', started: true }),
      // Due in 1 day -> next7Days
      makeTask({ taskId: 'next1', dueDate: '2026-12-11', started: false }),
      // Due in 7 days (inclusive) -> next7Days
      makeTask({ taskId: 'next7', dueDate: '2026-12-17', started: true }),
      // Due in 8 days + started -> inProgress
      makeTask({ taskId: 'future-started', dueDate: '2026-12-18', started: true }),
      // No due date + started -> inProgress
      makeTask({ taskId: 'nodue-started', dueDate: null, started: true }),
      // Due in 8 days + not started -> todo
      makeTask({ taskId: 'future-todo', dueDate: '2026-12-18', started: false }),
      // No due date + not started -> todo
      makeTask({ taskId: 'nodue-todo', dueDate: null, started: false }),
    ];

    const groups = groupMyTasks(tasks, now);
    expect(groups.map((g) => [g.key, g.tasks.map((t) => t.taskId)])).toEqual([
      ['overdue', ['overdue']],
      ['today', ['today']],
      ['next7Days', ['next1', 'next7']],
      ['inProgress', ['future-started', 'nodue-started']],
      ['todo', ['future-todo', 'nodue-todo']],
    ]);

    // Empty groups are omitted
    const onlyTodo = groupMyTasks([makeTask({ taskId: 'only', started: false })], now);
    expect(onlyTodo.map((g) => g.key)).toEqual(['todo']);
  });

  it('counts and filters my tasks (overdue by dueDate < today; inProgress/todo by started regardless of dueDate) and detects multiple boards', () => {
    const now = new Date(2026, 11, 10, 23, 45, 0);
    const tasks: HomeMyTask[] = [
      makeTask({
        taskId: 't1',
        boardId: 'b-1',
        dueDate: '2026-12-09',
        started: true,
      }),
      makeTask({
        taskId: 't2',
        boardId: 'b-1',
        dueDate: '2026-12-10',
        started: true,
      }),
      makeTask({
        taskId: 't3',
        boardId: 'b-1',
        dueDate: '2026-12-08',
        started: false,
      }),
      makeTask({
        taskId: 't4',
        boardId: 'b-2',
        dueDate: null,
        started: false,
      }),
    ];

    expect(countMyTaskFilters(tasks, now)).toEqual({
      all: 4,
      overdue: 2,
      inProgress: 2,
      todo: 2,
    });
    expect(filterMyTasks(tasks, 'overdue', now).map((t) => t.taskId)).toEqual([
      't1',
      't3',
    ]);
    expect(filterMyTasks(tasks, 'inProgress', now).map((t) => t.taskId)).toEqual([
      't1',
      't2',
    ]);
    expect(filterMyTasks(tasks, 'todo', now).map((t) => t.taskId)).toEqual(['t3', 't4']);

    expect(hasMultipleBoards([])).toBe(false);
    expect(hasMultipleBoards(tasks.slice(0, 3))).toBe(false);
    expect(hasMultipleBoards(tasks)).toBe(true);
  });

  it('formats home due dates for overdue, today, weekday within 6 days, and date beyond', () => {
    const tPt = i18n.getFixedT('pt-BR');
    // Thursday, Dec 10, 2026
    const now = new Date(2026, 11, 10, 14, 0, 0);

    expect(formatHomeDueDate('2026-12-09', tPt, 'pt-BR', now)).toBe('atrasada há 1 dia');
    expect(formatHomeDueDate('2026-12-08', tPt, 'pt-BR', now)).toBe('atrasada há 2 dias');
    expect(formatHomeDueDate('2026-12-10', tPt, 'pt-BR', now)).toBe('hoje');
    expect(formatHomeDueDate('2026-12-11', tPt, 'pt-BR', now)).toBe('sexta');
    expect(formatHomeDueDate('2026-12-17', tPt, 'pt-BR', now)).toMatch(/17.*dez/i);
  });

  it('coalesces consecutive status changes by same person on same task and drops round-trips', () => {
    const status = (id: string, name: string) => ({ id, name });

    // Newest-first: Revisão -> Concluído, Em andamento -> Revisão, A fazer -> Em andamento
    const run = [
      makeActivity({
        id: 'a3',
        field: 'status',
        oldValue: status('s2', 'Revisão'),
        newValue: status('s3', 'Concluído'),
      }),
      makeActivity({
        id: 'a2',
        field: 'status',
        oldValue: status('s1', 'Em andamento'),
        newValue: status('s2', 'Revisão'),
      }),
      makeActivity({
        id: 'a1',
        field: 'status',
        oldValue: status('s0', 'A fazer'),
        newValue: status('s1', 'Em andamento'),
      }),
    ];

    const collapsed = coalesceHomeActivity(run);
    expect(collapsed).toHaveLength(1);
    expect(collapsed[0]?.id).toBe('a3');
    expect(collapsed[0]?.oldValue).toEqual(status('s0', 'A fazer'));
    expect(collapsed[0]?.newValue).toEqual(status('s3', 'Concluído'));

    // Round-trip back to original status disappears completely
    const roundTrip = [
      makeActivity({
        id: 'b2',
        field: 'status',
        oldValue: status('s1', 'Em andamento'),
        newValue: status('s0', 'A fazer'),
      }),
      makeActivity({
        id: 'b1',
        field: 'status',
        oldValue: status('s0', 'A fazer'),
        newValue: status('s1', 'Em andamento'),
      }),
    ];
    expect(coalesceHomeActivity(roundTrip)).toEqual([]);

    // Different actor or intervening comment breaks the run
    const mixed = [
      makeActivity({
        id: 'c3',
        actor: { id: 'u-ana', name: 'Ana', avatarUrl: null },
        field: 'status',
        oldValue: status('s1', 'Em andamento'),
        newValue: status('s2', 'Concluído'),
      }),
      makeActivity({
        id: 'c2',
        actor: { id: 'u-beto', name: 'Beto', avatarUrl: null },
        field: 'status',
        oldValue: status('s0', 'A fazer'),
        newValue: status('s1', 'Em andamento'),
      }),
    ];
    expect(coalesceHomeActivity(mixed)).toHaveLength(2);
  });

  it('formats all home activity phrases, uses Você for current user, and never throws on unexpected values', () => {
    const tPt = i18n.getFixedT('pt-BR');
    const now = new Date(2026, 11, 10, 14, 0, 0);

    expect(
      formatHomeActivityAction(
        makeActivity({ field: 'created' }),
        'u-other',
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Ana criou a tarefa');

    expect(
      formatHomeActivityAction(
        makeActivity({ field: 'created' }),
        'u-ana',
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Você criou a tarefa');

    expect(
      formatHomeActivityAction(
        makeActivity({
          field: 'status',
          oldValue: { id: 's0', name: 'A fazer' },
          newValue: { id: 's1', name: 'Em andamento' },
        }),
        undefined,
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Ana moveu de A fazer para Em andamento');

    expect(
      formatHomeActivityAction(
        makeActivity({
          field: 'assignee',
          oldValue: null,
          newValue: { id: 'u-beto', name: 'Beto Costa' },
        }),
        undefined,
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Ana atribuiu a tarefa a Beto');

    expect(
      formatHomeActivityAction(
        makeActivity({
          field: 'assignee',
          oldValue: { id: 'u-beto', name: 'Beto Costa' },
          newValue: null,
        }),
        undefined,
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Ana removeu o responsável');

    expect(
      formatHomeActivityAction(
        makeActivity({ field: 'dueDate', oldValue: null, newValue: '2026-12-12' }),
        undefined,
        tPt,
        'pt-BR',
        now,
      ),
    ).toMatch(/^Ana definiu o prazo para 12.*dez/i);

    expect(
      formatHomeActivityAction(
        makeActivity({ field: 'dueDate', oldValue: '2026-12-12', newValue: null }),
        undefined,
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Ana removeu o prazo');

    expect(
      formatHomeActivityAction(
        makeActivity({
          field: 'attachment',
          oldValue: null,
          newValue: { id: 'att-1', fileName: 'foto.png' },
        }),
        undefined,
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Ana anexou foto.png');

    expect(
      formatHomeActivityAction(
        makeActivity({
          field: 'attachment',
          oldValue: { id: 'att-1', fileName: 'foto.png' },
          newValue: null,
        }),
        undefined,
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Ana removeu o anexo foto.png');

    expect(
      formatHomeActivityAction(
        makeActivity({ kind: 'COMMENT', field: null, oldValue: null, newValue: null }),
        undefined,
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Ana comentou');

    // Unexpected shapes never throw
    expect(
      formatHomeActivityAction(
        makeActivity({
          field: 'weird_field' as unknown as HomeActivity['field'],
          oldValue: { unexpected: 123 } as unknown as null,
          newValue: [1, 2, 3] as unknown as null,
        }),
        undefined,
        tPt,
        'pt-BR',
        now,
      ),
    ).toBe('Ana atualizou a tarefa');
  });
});
