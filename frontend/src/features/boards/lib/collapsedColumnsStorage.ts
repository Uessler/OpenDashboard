const STORAGE_KEY_PREFIX = 'opendashboard:collapsed-columns:';

function storageKey(boardId: string): string {
  return `${STORAGE_KEY_PREFIX}${boardId}`;
}

export function getCollapsedColumnIds(boardId: string): string[] {
  if (!boardId || typeof localStorage === 'undefined') {
    return [];
  }
  try {
    const raw = localStorage.getItem(storageKey(boardId));
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const valid = parsed.filter(
      (item): item is string => typeof item === 'string' && item.trim().length > 0,
    );
    return Array.from(new Set(valid));
  } catch {
    return [];
  }
}

export function setCollapsedColumnIds(
  boardId: string,
  statusIds: Iterable<string>,
): void {
  if (!boardId || typeof localStorage === 'undefined') {
    return;
  }
  const unique = Array.from(
    new Set(
      Array.from(statusIds).filter(
        (item) => typeof item === 'string' && item.trim().length > 0,
      ),
    ),
  );
  try {
    if (unique.length === 0) {
      localStorage.removeItem(storageKey(boardId));
    } else {
      localStorage.setItem(storageKey(boardId), JSON.stringify(unique));
    }
  } catch {
    // Ignore storage errors.
  }
}
