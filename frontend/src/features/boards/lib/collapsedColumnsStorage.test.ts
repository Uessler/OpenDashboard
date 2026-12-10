import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCollapsedColumnIds, setCollapsedColumnIds } from './collapsedColumnsStorage';

describe('collapsedColumnsStorage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns an empty list when nothing is stored', () => {
    expect(getCollapsedColumnIds('board-1')).toEqual([]);
  });

  it('stores and reads deduplicated collapsed column ids per board', () => {
    setCollapsedColumnIds('board-1', ['s1', 's2', 's1']);
    setCollapsedColumnIds('board-2', ['s9']);

    expect(localStorage.getItem('opendashboard:collapsed-columns:board-1')).toBe(
      JSON.stringify(['s1', 's2']),
    );
    expect(getCollapsedColumnIds('board-1')).toEqual(['s1', 's2']);
    expect(getCollapsedColumnIds('board-2')).toEqual(['s9']);
  });

  it('removes the key when setting an empty list', () => {
    setCollapsedColumnIds('board-1', ['s1']);
    expect(
      localStorage.getItem('opendashboard:collapsed-columns:board-1'),
    ).not.toBeNull();

    setCollapsedColumnIds('board-1', []);
    expect(localStorage.getItem('opendashboard:collapsed-columns:board-1')).toBeNull();
    expect(getCollapsedColumnIds('board-1')).toEqual([]);
  });

  it('returns an empty list for corrupted or non-array stored values', () => {
    localStorage.setItem('opendashboard:collapsed-columns:board-1', '{invalid-json');
    expect(getCollapsedColumnIds('board-1')).toEqual([]);

    localStorage.setItem(
      'opendashboard:collapsed-columns:board-1',
      JSON.stringify({ ids: ['s1'] }),
    );
    expect(getCollapsedColumnIds('board-1')).toEqual([]);

    localStorage.setItem(
      'opendashboard:collapsed-columns:board-1',
      JSON.stringify(['s1', 42, '', null, 's2']),
    );
    expect(getCollapsedColumnIds('board-1')).toEqual(['s1', 's2']);
  });

  it('handles localStorage errors gracefully', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(getCollapsedColumnIds('board-1')).toEqual([]);
    expect(() => setCollapsedColumnIds('board-1', ['s1'])).not.toThrow();
    expect(() => setCollapsedColumnIds('board-1', [])).not.toThrow();
  });
});
