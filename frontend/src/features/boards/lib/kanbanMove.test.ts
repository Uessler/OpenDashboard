import { describe, expect, it } from 'vitest';
import {
  applyOptimisticTaskMove,
  computeKanbanMove,
  computeKanbanMoveFromVisibleDrop,
  isOldFinishedTask,
  OLD_DONE_THRESHOLD_MS,
  resolveDropDestination,
} from './kanbanMove';

const STATUS_IDS = ['s-todo', 's-doing', 's-done'];

const SAMPLE_TASKS = [
  { id: 't1', statusId: 's-todo' },
  { id: 't2', statusId: 's-todo' },
  { id: 't3', statusId: 's-todo' },
  { id: 't4', statusId: 's-doing' },
  { id: 't5', statusId: 's-doing' },
];

describe('kanbanMove', () => {
  it('omits both afterTaskId and beforeTaskId when dropping into an empty column', () => {
    const dest = resolveDropDestination(SAMPLE_TASKS, STATUS_IDS, 't1', 'column:s-done');
    expect(dest).toEqual({ targetStatusId: 's-done', targetIndex: 0 });

    const move = computeKanbanMove(
      SAMPLE_TASKS,
      STATUS_IDS,
      't1',
      dest!.targetStatusId,
      dest!.targetIndex,
    );
    expect(move).toEqual({
      taskId: 't1',
      statusId: 's-done',
      afterTaskId: undefined,
      beforeTaskId: undefined,
      targetIndex: 0,
    });
  });

  it('sets afterTaskId to the last card when dropping onto a non-empty column container', () => {
    const dest = resolveDropDestination(SAMPLE_TASKS, STATUS_IDS, 't1', 'column:s-doing');
    expect(dest).toEqual({ targetStatusId: 's-doing', targetIndex: 2 });

    const move = computeKanbanMove(
      SAMPLE_TASKS,
      STATUS_IDS,
      't1',
      dest!.targetStatusId,
      dest!.targetIndex,
    );
    expect(move).toEqual({
      taskId: 't1',
      statusId: 's-doing',
      afterTaskId: 't5',
      beforeTaskId: undefined,
      targetIndex: 2,
    });
  });

  it('computes afterTaskId (above) and beforeTaskId (below) when inserting between cards in another column', () => {
    const dest = resolveDropDestination(SAMPLE_TASKS, STATUS_IDS, 't1', 't5');
    expect(dest).toEqual({ targetStatusId: 's-doing', targetIndex: 1 });

    const move = computeKanbanMove(
      SAMPLE_TASKS,
      STATUS_IDS,
      't1',
      dest!.targetStatusId,
      dest!.targetIndex,
    );
    expect(move).toEqual({
      taskId: 't1',
      statusId: 's-doing',
      afterTaskId: 't4',
      beforeTaskId: 't5',
      targetIndex: 1,
    });

    const optimistic = applyOptimisticTaskMove(SAMPLE_TASKS, STATUS_IDS, move!);
    expect(optimistic.filter((t) => t.statusId === 's-doing').map((t) => t.id)).toEqual([
      't4',
      't1',
      't5',
    ]);
    expect(optimistic.filter((t) => t.statusId === 's-todo').map((t) => t.id)).toEqual([
      't2',
      't3',
    ]);
  });

  it('reorders downwards within the same column (top -> middle and top -> bottom)', () => {
    // t1 onto t2 => [t2, t1, t3]
    const destMiddle = resolveDropDestination(SAMPLE_TASKS, STATUS_IDS, 't1', 't2');
    const moveMiddle = computeKanbanMove(
      SAMPLE_TASKS,
      STATUS_IDS,
      't1',
      destMiddle!.targetStatusId,
      destMiddle!.targetIndex,
    );
    expect(moveMiddle).toEqual({
      taskId: 't1',
      statusId: 's-todo',
      afterTaskId: 't2',
      beforeTaskId: 't3',
      targetIndex: 1,
    });
    expect(
      applyOptimisticTaskMove(SAMPLE_TASKS, STATUS_IDS, moveMiddle!)
        .filter((t) => t.statusId === 's-todo')
        .map((t) => t.id),
    ).toEqual(['t2', 't1', 't3']);

    // t1 onto t3 => [t2, t3, t1]
    const destBottom = resolveDropDestination(SAMPLE_TASKS, STATUS_IDS, 't1', 't3');
    const moveBottom = computeKanbanMove(
      SAMPLE_TASKS,
      STATUS_IDS,
      't1',
      destBottom!.targetStatusId,
      destBottom!.targetIndex,
    );
    expect(moveBottom).toEqual({
      taskId: 't1',
      statusId: 's-todo',
      afterTaskId: 't3',
      beforeTaskId: undefined,
      targetIndex: 2,
    });
  });

  it('reorders upwards within the same column (bottom -> top and bottom -> middle)', () => {
    // t3 onto t1 => [t3, t1, t2]
    const destTop = resolveDropDestination(SAMPLE_TASKS, STATUS_IDS, 't3', 't1');
    const moveTop = computeKanbanMove(
      SAMPLE_TASKS,
      STATUS_IDS,
      't3',
      destTop!.targetStatusId,
      destTop!.targetIndex,
    );
    expect(moveTop).toEqual({
      taskId: 't3',
      statusId: 's-todo',
      afterTaskId: undefined,
      beforeTaskId: 't1',
      targetIndex: 0,
    });
    expect(
      applyOptimisticTaskMove(SAMPLE_TASKS, STATUS_IDS, moveTop!)
        .filter((t) => t.statusId === 's-todo')
        .map((t) => t.id),
    ).toEqual(['t3', 't1', 't2']);

    // t3 onto t2 => [t1, t3, t2]
    const destMid = resolveDropDestination(SAMPLE_TASKS, STATUS_IDS, 't3', 't2');
    const moveMid = computeKanbanMove(
      SAMPLE_TASKS,
      STATUS_IDS,
      't3',
      destMid!.targetStatusId,
      destMid!.targetIndex,
    );
    expect(moveMid).toEqual({
      taskId: 't3',
      statusId: 's-todo',
      afterTaskId: 't1',
      beforeTaskId: 't2',
      targetIndex: 1,
    });
  });

  it('inserts AFTER the target card when dropping onto the lower half of the last card in another column', () => {
    const dest = resolveDropDestination(SAMPLE_TASKS, STATUS_IDS, 't1', 't5', true);
    expect(dest).toEqual({ targetStatusId: 's-doing', targetIndex: 2 });

    const move = computeKanbanMove(
      SAMPLE_TASKS,
      STATUS_IDS,
      't1',
      dest!.targetStatusId,
      dest!.targetIndex,
    );
    expect(move).toEqual({
      taskId: 't1',
      statusId: 's-doing',
      afterTaskId: 't5',
      beforeTaskId: undefined,
      targetIndex: 2,
    });
  });

  it('returns null on a no-op move to the same position', () => {
    expect(computeKanbanMove(SAMPLE_TASKS, STATUS_IDS, 't2', 's-todo', 1)).toBeNull();
  });

  it('detects old finished tasks (> 14 days) only in DONE columns', () => {
    const now = Date.parse('2026-12-10T12:00:00Z');
    const fifteenDaysAgo = new Date(
      now - OLD_DONE_THRESHOLD_MS - 3_600_000,
    ).toISOString();
    const tenDaysAgo = new Date(now - 10 * 86_400_000).toISOString();

    expect(isOldFinishedTask({ updatedAt: fifteenDaysAgo }, 'DONE', now)).toBe(true);
    expect(isOldFinishedTask({ updatedAt: tenDaysAgo }, 'DONE', now)).toBe(false);
    expect(isOldFinishedTask({ updatedAt: fifteenDaysAgo }, 'IN_PROGRESS', now)).toBe(
      false,
    );
    expect(isOldFinishedTask({ updatedAt: fifteenDaysAgo }, 'TODO', now)).toBe(false);
  });

  describe('computeKanbanMoveFromVisibleDrop (hidden tasks by Only mine or old DONE)', () => {
    // Full board:
    // s-todo:  [h1, v1, h2, v2, h3]   (visible: [v1, v2])
    // s-doing: [h4, v3, h5]           (visible: [v3])
    // s-done:  [h6, h7]               (visible: [] — all old DONE hidden)
    const FULL_TASKS = [
      { id: 'h1', statusId: 's-todo' },
      { id: 'v1', statusId: 's-todo' },
      { id: 'h2', statusId: 's-todo' },
      { id: 'v2', statusId: 's-todo' },
      { id: 'h3', statusId: 's-todo' },
      { id: 'h4', statusId: 's-doing' },
      { id: 'v3', statusId: 's-doing' },
      { id: 'h5', statusId: 's-doing' },
      { id: 'h6', statusId: 's-done' },
      { id: 'h7', statusId: 's-done' },
    ];
    const VISIBLE_IDS = new Set(['v1', 'v2', 'v3']);

    it.each([
      {
        label:
          'cross-column drop at top enters directly before first visible (neighbors h1 & v1)',
        activeId: 'v3',
        targetStatusId: 's-todo',
        visibleIndex: 0 as const,
        expected: {
          taskId: 'v3',
          statusId: 's-todo',
          afterTaskId: 'h1',
          beforeTaskId: 'v1',
          targetIndex: 1,
        },
      },
      {
        label:
          'cross-column drop after visible v1 enters directly after v1 (neighbors v1 & h2)',
        activeId: 'v3',
        targetStatusId: 's-todo',
        visibleIndex: 1,
        expected: {
          taskId: 'v3',
          statusId: 's-todo',
          afterTaskId: 'v1',
          beforeTaskId: 'h2',
          targetIndex: 2,
        },
      },
      {
        label:
          'cross-column drop after last visible v2 enters directly after v2 (neighbors v2 & h3)',
        activeId: 'v3',
        targetStatusId: 's-todo',
        visibleIndex: 2,
        expected: {
          taskId: 'v3',
          statusId: 's-todo',
          afterTaskId: 'v2',
          beforeTaskId: 'h3',
          targetIndex: 4,
        },
      },
      {
        label:
          'drop into column with no visible tasks (only hidden old DONE) goes to end of full column',
        activeId: 'v3',
        targetStatusId: 's-done',
        visibleIndex: 0,
        expected: {
          taskId: 'v3',
          statusId: 's-done',
          afterTaskId: 'h7',
          beforeTaskId: undefined,
          targetIndex: 2,
        },
      },
      {
        label: 'drop onto collapsed/container column (end) goes to end of full column',
        activeId: 'v3',
        targetStatusId: 's-todo',
        visibleIndex: 'end' as const,
        expected: {
          taskId: 'v3',
          statusId: 's-todo',
          afterTaskId: 'h3',
          beforeTaskId: undefined,
          targetIndex: 5,
        },
      },
      {
        label:
          'same-column reorder down (v1 after v2) enters directly after v2 in full column',
        activeId: 'v1',
        targetStatusId: 's-todo',
        visibleIndex: 1,
        expected: {
          taskId: 'v1',
          statusId: 's-todo',
          afterTaskId: 'v2',
          beforeTaskId: 'h3',
          targetIndex: 3,
        },
      },
      {
        label:
          'same-column reorder up (v2 to top) enters directly before v1 in full column',
        activeId: 'v2',
        targetStatusId: 's-todo',
        visibleIndex: 0,
        expected: {
          taskId: 'v2',
          statusId: 's-todo',
          afterTaskId: 'h1',
          beforeTaskId: 'v1',
          targetIndex: 1,
        },
      },
      {
        label:
          'same-column drop at own visible index is a no-op even with hidden neighbors',
        activeId: 'v2',
        targetStatusId: 's-todo',
        visibleIndex: 1,
        expected: null,
      },
      {
        label:
          'same-column drop onto container (end) when already last visible card is a no-op',
        activeId: 'v2',
        targetStatusId: 's-todo',
        visibleIndex: 'end' as const,
        expected: null,
      },
      {
        label:
          'same-column drop onto container (end) moves first visible card directly after last visible (not after hidden)',
        activeId: 'v1',
        targetStatusId: 's-todo',
        visibleIndex: 'end' as const,
        expected: {
          taskId: 'v1',
          statusId: 's-todo',
          afterTaskId: 'v2',
          beforeTaskId: 'h3',
          targetIndex: 3,
        },
      },
    ])('$label', ({ activeId, targetStatusId, visibleIndex, expected }) => {
      const move = computeKanbanMoveFromVisibleDrop(
        FULL_TASKS,
        VISIBLE_IDS,
        STATUS_IDS,
        activeId,
        targetStatusId,
        visibleIndex,
      );
      expect(move).toEqual(expected);
    });

    it('treats same-column container drop (end) as no-op when only one visible card sits above hidden cards (M1, X1, X2, X3)', () => {
      const col = [
        { id: 'M1', statusId: 's-done' },
        { id: 'X1', statusId: 's-done' },
        { id: 'X2', statusId: 's-done' },
        { id: 'X3', statusId: 's-done' },
      ];
      const move = computeKanbanMoveFromVisibleDrop(
        col,
        new Set(['M1']),
        STATUS_IDS,
        'M1',
        's-done',
        'end',
      );
      expect(move).toBeNull();
    });
  });

  it('updates updatedAt on applyOptimisticTaskMove so an old task dragged into DONE stays visible before API responds', () => {
    const now = Date.now();
    const twentyDaysAgo = new Date(now - 20 * 86_400_000).toISOString();
    const tasksWithDates = [
      { id: 'old-1', statusId: 's-doing', updatedAt: twentyDaysAgo },
    ];
    const move = computeKanbanMove(tasksWithDates, STATUS_IDS, 'old-1', 's-done', 0)!;
    const updated = applyOptimisticTaskMove(tasksWithDates, STATUS_IDS, move);

    expect(updated[0]?.statusId).toBe('s-done');
    expect(updated[0]?.updatedAt).not.toBe(twentyDaysAgo);
    expect(isOldFinishedTask(updated[0]!, 'DONE', now)).toBe(false);
  });
});
