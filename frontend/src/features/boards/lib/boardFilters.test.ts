import { describe, expect, it } from 'vitest';
import {
  countActiveFilters,
  EMPTY_BOARD_FILTERS,
  parseBoardSearchParams,
  updateBoardSearchParams,
} from './boardFilters';
import { formatLocalDate, isDueDateOverdue } from './dueDate';

describe('boardFilters URL helpers', () => {
  it('parses repeated status, priority, label, assignee, dueBy, q, view and task', () => {
    const params = new URLSearchParams(
      'view=list&status=s1&status=s2&assignee=me&priority=HIGH&priority=URGENT&label=l1&dueBy=2026-12-31&q=bug&task=t9',
    );
    const parsed = parseBoardSearchParams(params);

    expect(parsed).toEqual({
      view: 'list',
      taskId: 't9',
      mine: false,
      filters: {
        status: ['s1', 's2'],
        assignee: 'me',
        priority: ['HIGH', 'URGENT'],
        label: ['l1'],
        dueBy: '2026-12-31',
        q: 'bug',
      },
    });
    expect(countActiveFilters(parsed.filters)).toBe(8);
    expect(parseBoardSearchParams(new URLSearchParams('mine=1')).mine).toBe(true);
  });

  it('preserves filters and task when switching between board and list views', () => {
    const initial = new URLSearchParams('priority=HIGH&assignee=none&task=t42');

    const asList = updateBoardSearchParams(initial, { view: 'list' });
    expect(asList.get('view')).toBe('list');
    expect(asList.getAll('priority')).toEqual(['HIGH']);
    expect(asList.get('assignee')).toBe('none');
    expect(asList.get('task')).toBe('t42');

    const backToBoard = updateBoardSearchParams(asList, { view: 'board' });
    expect(backToBoard.get('view')).toBeNull();
    expect(backToBoard.getAll('priority')).toEqual(['HIGH']);
    expect(backToBoard.get('assignee')).toBe('none');
    expect(backToBoard.get('task')).toBe('t42');
  });

  it('clears filters while keeping view and task intact', () => {
    const initial = new URLSearchParams('view=list&q=api&priority=LOW&task=t7');
    const cleared = updateBoardSearchParams(initial, { filters: EMPTY_BOARD_FILTERS });

    expect(cleared.get('view')).toBe('list');
    expect(cleared.get('task')).toBe('t7');
    expect(cleared.get('q')).toBeNull();
    expect(cleared.getAll('priority')).toEqual([]);
  });
});

describe('dueDate helpers', () => {
  it('marks past due dates as overdue unless status category is DONE', () => {
    const now = new Date(2026, 11, 10); // 2026-12-10 local
    expect(isDueDateOverdue('2026-12-09', 'TODO', now)).toBe(true);
    expect(isDueDateOverdue('2026-12-10', 'TODO', now)).toBe(false);
    expect(isDueDateOverdue('2026-12-09', 'DONE', now)).toBe(false);
    expect(isDueDateOverdue(null, 'TODO', now)).toBe(false);
  });

  it('formats YYYY-MM-DD in local calendar without timezone day shift', () => {
    const formatted = formatLocalDate('2026-12-10', 'en');
    expect(formatted).toContain('10');
  });
});
