import { describe, expect, it } from 'vitest';
import {
  applyOptimisticTaskMove,
  computeKanbanMove,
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
});
