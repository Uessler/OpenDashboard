const LAST_TEAM_ID_KEY = 'opendashboard.lastTeamId';

export function getLastTeamId(): string | null {
  if (typeof localStorage === 'undefined') {
    return null;
  }
  try {
    const value = localStorage.getItem(LAST_TEAM_ID_KEY);
    return value?.trim() || null;
  } catch {
    return null;
  }
}

export function setLastTeamId(teamId: string): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(LAST_TEAM_ID_KEY, teamId);
  } catch {
    // Ignore storage errors.
  }
}

export function clearLastTeamId(): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.removeItem(LAST_TEAM_ID_KEY);
  } catch {
    // Ignore storage errors.
  }
}
