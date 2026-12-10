import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { teamReportsPrefixKey } from '@/features/reports/api/reportsApi';
import { teamHomeQueryKey } from '@/features/teams/api/teamsApi';
import {
  taskAttachmentsQueryKey,
  taskCommentsQueryKey,
  taskHistoryQueryKey,
  taskQueryKey,
  taskSubtasksQueryKey,
  taskTimeQueryKey,
} from '@/features/tasks/api/tasksApi';
import { notifyUnauthorized, resolveSameOriginBaseUrl } from '@/shared/api/client';
import type { components } from '@/shared/api/schema';
import { boardQueryKey, boardTasksPrefixKey, teamBoardsQueryKey } from '../api/boardsApi';

export type BoardEventType = components['schemas']['BoardEventType'];
export type TaskEventData = components['schemas']['TaskEventData'];
export type TaskActivityEventData = components['schemas']['TaskActivityEventData'];
export type BoardEventData = components['schemas']['BoardEventData'];

export type BoardRealtimeStatus = 'connecting' | 'live' | 'reconnecting' | 'closed';

export interface UseBoardEventsOptions {
  boardId: string | undefined;
  teamId?: string;
  activeTaskId?: string | null;
  isDragging?: boolean;
  batchDelayMs?: number;
  initialReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  onBoardDeleted?: () => void;
  onBoardUnavailable?: () => void;
}

interface PendingInvalidation {
  queryKey: readonly unknown[];
  exact?: boolean;
}

const DEFAULT_BATCH_DELAY_MS = 300;
const DEFAULT_INITIAL_RECONNECT_DELAY_MS = 1000;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 30_000;

function parseJsonData<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function useBoardEvents({
  boardId,
  teamId,
  activeTaskId = null,
  isDragging = false,
  batchDelayMs = DEFAULT_BATCH_DELAY_MS,
  initialReconnectDelayMs = DEFAULT_INITIAL_RECONNECT_DELAY_MS,
  maxReconnectDelayMs = DEFAULT_MAX_RECONNECT_DELAY_MS,
  onBoardDeleted,
  onBoardUnavailable,
}: UseBoardEventsOptions): BoardRealtimeStatus {
  const queryClient = useQueryClient();
  const [statusState, setStatusState] = useState<{
    boardId: string | undefined;
    status: BoardRealtimeStatus;
  }>({ boardId, status: 'connecting' });
  const status: BoardRealtimeStatus =
    statusState.boardId === boardId ? statusState.status : 'connecting';

  const isDraggingRef = useRef(isDragging);
  const activeTaskIdRef = useRef(activeTaskId);
  const teamIdRef = useRef(teamId);
  const onBoardDeletedRef = useRef(onBoardDeleted);
  const onBoardUnavailableRef = useRef(onBoardUnavailable);

  const pendingRef = useRef<Map<string, PendingInvalidation>>(new Map());
  const batchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    activeTaskIdRef.current = activeTaskId;
  }, [activeTaskId]);

  useEffect(() => {
    teamIdRef.current = teamId;
  }, [teamId]);

  useEffect(() => {
    onBoardDeletedRef.current = onBoardDeleted;
  }, [onBoardDeleted]);

  useEffect(() => {
    onBoardUnavailableRef.current = onBoardUnavailable;
  }, [onBoardUnavailable]);

  const flushInvalidations = useCallback(() => {
    if (batchTimerRef.current !== null) {
      clearTimeout(batchTimerRef.current);
      batchTimerRef.current = null;
    }
    if (isDraggingRef.current || pendingRef.current.size === 0) {
      return;
    }

    const batch = Array.from(pendingRef.current.values());
    pendingRef.current.clear();

    for (const item of batch) {
      void queryClient.invalidateQueries({
        queryKey: item.queryKey,
        exact: item.exact,
      });
    }
  }, [queryClient]);

  const enqueueInvalidation = useCallback(
    (queryKey: readonly unknown[], exact = false) => {
      const dedupeKey = `${exact ? 'E:' : 'P:'}${JSON.stringify(queryKey)}`;
      pendingRef.current.set(dedupeKey, { queryKey, exact });

      if (isDraggingRef.current) {
        return;
      }
      if (batchTimerRef.current === null) {
        batchTimerRef.current = setTimeout(() => {
          batchTimerRef.current = null;
          flushInvalidations();
        }, batchDelayMs);
      }
    },
    [batchDelayMs, flushInvalidations],
  );

  useEffect(() => {
    isDraggingRef.current = isDragging;
    if (!isDragging && pendingRef.current.size > 0) {
      flushInvalidations();
    }
  }, [isDragging, flushInvalidations]);

  useEffect(() => {
    if (!boardId || typeof EventSource === 'undefined') {
      return;
    }

    const pendingMap = pendingRef.current;
    let cancelled = false;
    let permanentlyClosed = false;
    let hasDisconnected = false;
    let reconnectDelay = initialReconnectDelayMs;
    let activeSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let probeController: AbortController | null = null;

    const eventsUrl = `${resolveSameOriginBaseUrl()}/api/boards/${encodeURIComponent(boardId)}/events`;
    const probeUrl = `${resolveSameOriginBaseUrl()}/api/boards/${encodeURIComponent(boardId)}`;

    function setBoardStatus(nextStatus: BoardRealtimeStatus) {
      setStatusState({ boardId, status: nextStatus });
    }

    function cleanupActiveConnection() {
      if (activeSource) {
        activeSource.close();
        activeSource = null;
      }
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (probeController) {
        probeController.abort();
        probeController = null;
      }
    }

    function invalidateFullBoard() {
      enqueueInvalidation(boardQueryKey(boardId!), true);
      enqueueInvalidation(boardTasksPrefixKey(boardId!), false);
      if (teamIdRef.current) {
        enqueueInvalidation(teamBoardsQueryKey(teamIdRef.current), false);
        enqueueInvalidation(teamReportsPrefixKey(teamIdRef.current), false);
        enqueueInvalidation(teamHomeQueryKey(teamIdRef.current), false);
      }
      const openTaskId = activeTaskIdRef.current;
      if (openTaskId) {
        enqueueInvalidation(taskQueryKey(openTaskId), true);
        enqueueInvalidation(taskSubtasksQueryKey(openTaskId), false);
        enqueueInvalidation(taskTimeQueryKey(openTaskId), false);
        enqueueInvalidation(taskCommentsQueryKey(openTaskId), false);
        enqueueInvalidation(taskAttachmentsQueryKey(openTaskId), false);
        enqueueInvalidation(taskHistoryQueryKey(openTaskId), false);
      }
    }

    function scheduleReconnect() {
      if (cancelled || permanentlyClosed) {
        return;
      }
      const delay = reconnectDelay;
      reconnectDelay = Math.min(reconnectDelay * 2, maxReconnectDelayMs);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    }

    async function handleConnectionError(failedSource: EventSource) {
      if (cancelled || permanentlyClosed || activeSource !== failedSource) {
        return;
      }
      failedSource.close();
      activeSource = null;
      hasDisconnected = true;
      setBoardStatus('reconnecting');

      probeController?.abort();
      const controller = new AbortController();
      probeController = controller;

      try {
        const response = await globalThis.fetch(probeUrl, {
          method: 'GET',
          credentials: 'same-origin',
          signal: controller.signal,
        });
        if (cancelled || permanentlyClosed) {
          return;
        }
        if (response.status === 401) {
          permanentlyClosed = true;
          setBoardStatus('closed');
          notifyUnauthorized(eventsUrl);
          return;
        }
        if (response.status === 404) {
          permanentlyClosed = true;
          setBoardStatus('closed');
          if (teamIdRef.current) {
            void queryClient.invalidateQueries({
              queryKey: teamBoardsQueryKey(teamIdRef.current),
            });
          }
          onBoardUnavailableRef.current?.();
          return;
        }
      } catch {
        if (cancelled || permanentlyClosed) {
          return;
        }
      }

      scheduleReconnect();
    }

    function handleTaskEvent(type: BoardEventType, event: MessageEvent<string>) {
      const data = parseJsonData<TaskEventData>(event.data);
      enqueueInvalidation(boardTasksPrefixKey(boardId!), false);
      if (teamIdRef.current) {
        enqueueInvalidation(teamReportsPrefixKey(teamIdRef.current), false);
        enqueueInvalidation(teamHomeQueryKey(teamIdRef.current), false);
      }
      if (!data) {
        return;
      }
      enqueueInvalidation(taskQueryKey(data.taskId), true);
      if (type === 'task.updated' || type === 'task.moved') {
        enqueueInvalidation(taskHistoryQueryKey(data.taskId), false);
      }
      if (data.parentId) {
        enqueueInvalidation(taskQueryKey(data.parentId), true);
        enqueueInvalidation(taskSubtasksQueryKey(data.parentId), false);
        if (type === 'task.deleted') {
          enqueueInvalidation(taskTimeQueryKey(data.parentId), false);
        }
      }
      if ((type === 'task.created' || type === 'task.deleted') && teamIdRef.current) {
        enqueueInvalidation(teamBoardsQueryKey(teamIdRef.current), false);
      }
    }

    function handleTaskActivityEvent(
      type: 'task.comments_changed' | 'task.attachments_changed',
      event: MessageEvent<string>,
    ) {
      const data = parseJsonData<TaskActivityEventData>(event.data);
      enqueueInvalidation(boardTasksPrefixKey(boardId!), false);
      if (teamIdRef.current) {
        enqueueInvalidation(teamReportsPrefixKey(teamIdRef.current), false);
        enqueueInvalidation(teamHomeQueryKey(teamIdRef.current), false);
      }
      if (!data) {
        return;
      }
      enqueueInvalidation(taskQueryKey(data.taskId), true);
      enqueueInvalidation(taskHistoryQueryKey(data.taskId), false);
      if (type === 'task.comments_changed') {
        enqueueInvalidation(taskCommentsQueryKey(data.taskId), false);
      } else {
        enqueueInvalidation(taskAttachmentsQueryKey(data.taskId), false);
      }
    }

    function handleTaskTimeChanged(event: MessageEvent<string>) {
      const data = parseJsonData<TaskEventData>(event.data);
      if (teamIdRef.current) {
        enqueueInvalidation(teamReportsPrefixKey(teamIdRef.current), false);
        enqueueInvalidation(teamHomeQueryKey(teamIdRef.current), false);
      }
      if (!data) {
        return;
      }
      enqueueInvalidation(taskTimeQueryKey(data.taskId), false);
      enqueueInvalidation(taskQueryKey(data.taskId), true);
      enqueueInvalidation(taskHistoryQueryKey(data.taskId), false);
      if (data.parentId) {
        enqueueInvalidation(taskTimeQueryKey(data.parentId), false);
        enqueueInvalidation(taskQueryKey(data.parentId), true);
        enqueueInvalidation(taskHistoryQueryKey(data.parentId), false);
      }
    }

    function handleBoardUpdated(event: MessageEvent<string>) {
      const data = parseJsonData<BoardEventData>(event.data);
      const targetBoardId = data?.boardId ?? boardId!;
      enqueueInvalidation(boardQueryKey(targetBoardId), true);
      if (teamIdRef.current) {
        enqueueInvalidation(teamBoardsQueryKey(teamIdRef.current), false);
        enqueueInvalidation(teamReportsPrefixKey(teamIdRef.current), false);
        enqueueInvalidation(teamHomeQueryKey(teamIdRef.current), false);
      }
    }

    function handleBoardDeleted() {
      permanentlyClosed = true;
      cleanupActiveConnection();
      setBoardStatus('closed');
      if (teamIdRef.current) {
        void queryClient.invalidateQueries({
          queryKey: teamBoardsQueryKey(teamIdRef.current),
        });
        void queryClient.invalidateQueries({
          queryKey: teamReportsPrefixKey(teamIdRef.current),
        });
        void queryClient.invalidateQueries({
          queryKey: teamHomeQueryKey(teamIdRef.current),
        });
      }
      onBoardDeletedRef.current?.();
    }

    function connect() {
      if (cancelled || permanentlyClosed) {
        return;
      }
      const source = new EventSource(eventsUrl);
      activeSource = source;

      source.addEventListener('ready', () => {
        if (cancelled || permanentlyClosed || activeSource !== source) {
          return;
        }
        reconnectDelay = initialReconnectDelayMs;
        setBoardStatus('live');
        if (hasDisconnected) {
          hasDisconnected = false;
          invalidateFullBoard();
        } else {
          enqueueInvalidation(boardTasksPrefixKey(boardId!), false);
        }
      });

      const taskEvents: BoardEventType[] = [
        'task.created',
        'task.updated',
        'task.moved',
        'task.deleted',
      ];
      for (const eventType of taskEvents) {
        source.addEventListener(eventType, (event) => {
          handleTaskEvent(eventType, event as MessageEvent<string>);
        });
      }

      source.addEventListener('task.comments_changed', (event) => {
        handleTaskActivityEvent('task.comments_changed', event as MessageEvent<string>);
      });

      source.addEventListener('task.attachments_changed', (event) => {
        handleTaskActivityEvent(
          'task.attachments_changed',
          event as MessageEvent<string>,
        );
      });

      source.addEventListener('task.time_changed', (event) => {
        handleTaskTimeChanged(event as MessageEvent<string>);
      });

      source.addEventListener('board.updated', (event) => {
        handleBoardUpdated(event as MessageEvent<string>);
      });

      source.addEventListener('board.deleted', () => {
        handleBoardDeleted();
      });

      source.onerror = () => {
        void handleConnectionError(source);
      };
    }

    connect();

    return () => {
      cancelled = true;
      cleanupActiveConnection();
      if (batchTimerRef.current !== null) {
        clearTimeout(batchTimerRef.current);
        batchTimerRef.current = null;
      }
      pendingMap.clear();
    };
  }, [
    boardId,
    enqueueInvalidation,
    initialReconnectDelayMs,
    maxReconnectDelayMs,
    queryClient,
  ]);

  return status;
}
