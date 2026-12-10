import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { boardTasksPrefixKey } from '@/features/boards/api/boardsApi';

export interface TaskConflictState {
  taskId: string;
  attemptedValue: string;
  message: string;
}

interface UseTaskConflictOptions {
  taskId: string | null | undefined;
  boardId: string | undefined;
  refetchTask: () => Promise<unknown>;
}

export function useTaskConflict({
  taskId,
  boardId,
  refetchTask,
}: UseTaskConflictOptions) {
  const queryClient = useQueryClient();
  const [conflictState, setConflictState] = useState<TaskConflictState | null>(null);
  const [syncToken, setSyncToken] = useState(0);
  const [isReloadingConflict, setIsReloadingConflict] = useState(false);

  const activeConflict =
    conflictState && taskId && conflictState.taskId === taskId ? conflictState : null;

  const handleConflict = useCallback(
    (attemptedValue: string, message: string) => {
      if (!taskId) {
        return;
      }
      setConflictState({ taskId, attemptedValue, message });
    },
    [taskId],
  );

  const clearConflict = useCallback(() => {
    setConflictState(null);
  }, []);

  const handleReload = useCallback(async () => {
    setIsReloadingConflict(true);
    try {
      await refetchTask();
      if (boardId) {
        void queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) });
      }
      setConflictState(null);
      setSyncToken((prev) => prev + 1);
    } finally {
      setIsReloadingConflict(false);
    }
  }, [boardId, queryClient, refetchTask]);

  return {
    activeConflict,
    syncToken,
    isReloadingConflict,
    handleConflict,
    handleReload,
    clearConflict,
  };
}
