import type { TFunction } from 'i18next';
import type { Status } from '@/features/boards/api/boardsApi';
import type { Member } from '@/features/teams/api/teamsApi';
import {
  type HookInput,
  type HookTrigger,
  MAX_RECIPIENTS_PER_HOOK,
} from '../api/hooksApi';

export interface HookDraft {
  trigger: HookTrigger;
  targetStatusId: string | null;
  recipientIds: string[];
}

export function getDefaultTargetStatusId(statuses: readonly Status[]): string | null {
  const doneStatus = statuses.find((status) => status.category === 'DONE');
  return doneStatus?.id ?? statuses[0]?.id ?? null;
}

export function createDefaultHookDraft(
  statuses: readonly Status[],
  currentUserId?: string,
  members?: readonly Member[],
): HookDraft {
  const canPreselectCurrentUser = Boolean(
    currentUserId &&
    (!members ||
      members.length === 0 ||
      members.some((member) => member.userId === currentUserId)),
  );

  return {
    trigger: 'STATUS_CHANGED_TO',
    targetStatusId: getDefaultTargetStatusId(statuses),
    recipientIds: canPreselectCurrentUser && currentUserId ? [currentUserId] : [],
  };
}

export function validateHookDraft(draft: HookDraft, t: TFunction): string | null {
  if (draft.trigger === 'STATUS_CHANGED_TO' && !draft.targetStatusId) {
    return t('hooks.validation.targetStatusRequired');
  }
  if (draft.recipientIds.length === 0) {
    return t('hooks.validation.recipientsRequired');
  }
  if (draft.recipientIds.length > MAX_RECIPIENTS_PER_HOOK) {
    return t('hooks.validation.recipientsMax', { max: MAX_RECIPIENTS_PER_HOOK });
  }
  return null;
}

export function toHookInput(draft: HookDraft): HookInput {
  return {
    channel: 'EMAIL',
    trigger: draft.trigger,
    targetStatusId: draft.trigger === 'STATUS_CHANGED_TO' ? draft.targetStatusId : null,
    recipientIds: draft.recipientIds,
  };
}
