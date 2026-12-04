import { beforeEach, describe, expect, it } from 'vitest';
import { clearLastTeamId, getLastTeamId, setLastTeamId } from './lastTeamStorage';

describe('lastTeamStorage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists, reads, and clears last team id', () => {
    expect(getLastTeamId()).toBeNull();
    setLastTeamId('team-1');
    expect(getLastTeamId()).toBe('team-1');
    clearLastTeamId();
    expect(getLastTeamId()).toBeNull();
  });
});
