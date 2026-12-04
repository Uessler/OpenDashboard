import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, Mail, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Status } from '@/features/boards/api/boardsApi';
import type { Member } from '@/features/teams/api/teamsApi';
import { ConfirmActionDialog } from '@/features/teams/components/ConfirmActionDialog';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { getInitials } from '@/shared/lib/initials';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import {
  type Hook,
  MAX_HOOKS_PER_TASK,
  taskHooksQueryKey,
  useCreateHook,
  useDeleteHook,
  useTaskHooks,
  useUpdateHook,
} from '../api/hooksApi';
import {
  createDefaultHookDraft,
  type HookDraft,
  toHookInput,
  validateHookDraft,
} from '../lib/hookDraft';
import { HookFormFields } from './HookFormFields';

interface TaskHooksSectionProps {
  taskId: string;
  statuses: Status[];
  members: Member[];
  currentUserId?: string;
}

export function TaskHooksSection({
  taskId,
  statuses,
  members,
  currentUserId,
}: TaskHooksSectionProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const {
    data: hooks,
    isPending,
    isError,
    error,
    refetch,
    isFetching,
  } = useTaskHooks(taskId);
  const createHook = useCreateHook(taskId);
  const editHook = useUpdateHook(taskId);
  const toggleHook = useUpdateHook(taskId);
  const deleteHook = useDeleteHook(taskId);

  const [createDraft, setCreateDraft] = useState<HookDraft | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingHookId, setEditingHookId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<HookDraft | null>(null);
  const [editHadFormerMembers, setEditHadFormerMembers] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [togglingHookId, setTogglingHookId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<Hook | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses]);
  const list = hooks ?? [];
  const limitReached = list.length >= MAX_HOOKS_PER_TASK;

  function handleHookConflict(message: string) {
    setConflictMessage(message);
    setEditingHookId(null);
    setEditDraft(null);
    setEditError(null);
    void queryClient.invalidateQueries({ queryKey: taskHooksQueryKey(taskId) });
  }

  function handleOpenCreate() {
    setConflictMessage(null);
    setActionError(null);
    setCreateError(null);
    setEditingHookId(null);
    setEditDraft(null);
    setCreateDraft(createDefaultHookDraft(statuses, currentUserId, members));
  }

  function handleSaveCreate() {
    if (!createDraft) {
      return;
    }
    const validationError = validateHookDraft(createDraft, t);
    if (validationError) {
      setCreateError(validationError);
      return;
    }
    setCreateError(null);
    createHook.mutate(toHookInput(createDraft), {
      onSuccess: () => {
        setCreateDraft(null);
      },
      onError: (err) => {
        setCreateError(translateApiError(err, t).message);
      },
    });
  }

  function handleStartEdit(hook: Hook) {
    setConflictMessage(null);
    setActionError(null);
    setCreateDraft(null);
    setEditError(null);
    const activeRecipientIds = hook.recipients
      .filter((recipient) => recipient.isMember)
      .map((recipient) => recipient.userId);
    setEditHadFormerMembers(hook.recipients.some((recipient) => !recipient.isMember));
    setEditingHookId(hook.id);
    setEditDraft({
      trigger: hook.trigger,
      targetStatusId: hook.targetStatusId,
      recipientIds: activeRecipientIds,
    });
  }

  function handleCancelEdit() {
    setEditingHookId(null);
    setEditDraft(null);
    setEditHadFormerMembers(false);
    setEditError(null);
  }

  function handleSaveEdit(hook: Hook) {
    if (!editDraft) {
      return;
    }
    const validationError = validateHookDraft(editDraft, t);
    if (validationError) {
      setEditError(validationError);
      return;
    }
    setEditError(null);
    editHook.mutate(
      {
        hookId: hook.id,
        body: {
          trigger: editDraft.trigger,
          targetStatusId:
            editDraft.trigger === 'STATUS_CHANGED_TO' ? editDraft.targetStatusId : null,
          recipientIds: editDraft.recipientIds,
          version: hook.version,
        },
      },
      {
        onSuccess: () => {
          handleCancelEdit();
        },
        onError: (err) => {
          const translated = translateApiError(err, t);
          if (
            (err instanceof ApiError && err.status === 409) ||
            translated.code === 'hook.version_conflict'
          ) {
            handleHookConflict(translated.message);
          } else {
            setEditError(translated.message);
          }
        },
      },
    );
  }

  function handleToggleActive(hook: Hook) {
    setConflictMessage(null);
    setActionError(null);
    setTogglingHookId(hook.id);
    toggleHook.mutate(
      {
        hookId: hook.id,
        body: {
          active: !hook.active,
          version: hook.version,
        },
      },
      {
        onError: (err) => {
          const translated = translateApiError(err, t);
          if (
            (err instanceof ApiError && err.status === 409) ||
            translated.code === 'hook.version_conflict'
          ) {
            handleHookConflict(translated.message);
          } else {
            setActionError(translated.message);
          }
        },
        onSettled: () => {
          setTogglingHookId(null);
        },
      },
    );
  }

  return (
    <section aria-labelledby="task-hooks-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="text-muted-foreground h-4 w-4 shrink-0" aria-hidden="true" />
          <h3 id="task-hooks-heading" className="text-foreground text-sm font-semibold">
            {t('hooks.sectionTitle')}
          </h3>
          {list.length > 0 && (
            <span className="text-muted-foreground text-xs font-medium tabular-nums">
              {list.length}
            </span>
          )}
        </div>

        {!createDraft && !limitReached && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            onClick={handleOpenCreate}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('hooks.addButton')}</span>
          </Button>
        )}
      </div>

      <p className="text-muted-foreground text-xs">{t('hooks.creatorOnlyNote')}</p>

      {conflictMessage && (
        <div
          role="alert"
          className="space-y-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <p className="font-semibold">{t('hooks.conflictTitle')}</p>
              <p className="leading-relaxed text-amber-900">{conflictMessage}</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-amber-900 hover:bg-amber-100"
              aria-label={t('common.dismiss')}
              onClick={() => setConflictMessage(null)}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="bg-card h-7 border-amber-300 text-xs hover:bg-amber-100"
            disabled={isFetching}
            onClick={() => {
              setConflictMessage(null);
              void refetch();
            }}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>{t('hooks.conflictReload')}</span>
          </Button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3 py-2 text-xs"
        >
          {actionError}
        </div>
      )}

      {createDraft && (
        <div className="border-border bg-muted/20 space-y-3 rounded-lg border p-3.5">
          <HookFormFields
            value={createDraft}
            statuses={statuses}
            members={members}
            currentUserId={currentUserId}
            disabled={createHook.isPending}
            errorMessage={createError}
            onChange={(next) => {
              setCreateDraft(next);
              if (createError) setCreateError(null);
            }}
          />
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={createHook.isPending}
              onClick={() => {
                setCreateDraft(null);
                setCreateError(null);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={createHook.isPending}
              onClick={handleSaveCreate}
            >
              {createHook.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </div>
      )}

      {isPending ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="border-border flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs"
        >
          <span className="text-muted-foreground">
            {translateApiError(error, t).message}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : list.length === 0 ? (
        !createDraft && (
          <p className="text-muted-foreground text-xs">{t('hooks.empty')}</p>
        )
      ) : (
        <ul className="space-y-2.5">
          {list.map((hook) => {
            const isEditing = editingHookId === hook.id && editDraft !== null;
            const targetStatusName = hook.targetStatusId
              ? (statusById.get(hook.targetStatusId)?.name ?? t('common.none'))
              : t('common.none');
            const triggerSummary =
              hook.trigger === 'STATUS_CHANGED_TO'
                ? t('hooks.summary.statusChangedTo', { status: targetStatusName })
                : t('hooks.summary.anyChange');

            return (
              <li
                key={hook.id}
                className={cn(
                  'border-border bg-card rounded-lg border p-3.5 transition-opacity',
                  !hook.active && !isEditing && 'opacity-70',
                )}
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <HookFormFields
                      value={editDraft}
                      statuses={statuses}
                      members={members}
                      currentUserId={currentUserId}
                      disabled={editHook.isPending}
                      errorMessage={editError}
                      formerMembersRemoved={editHadFormerMembers}
                      onChange={(next) => {
                        setEditDraft(next);
                        if (editError) setEditError(null);
                      }}
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={editHook.isPending}
                        onClick={handleCancelEdit}
                      >
                        {t('common.cancel')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={editHook.isPending}
                        onClick={() => handleSaveEdit(hook)}
                      >
                        {editHook.isPending ? t('common.saving') : t('common.save')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <p className="text-foreground text-xs font-medium">
                          {triggerSummary}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="secondary"
                            className="gap-1 text-[10px] font-normal"
                          >
                            <Mail className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>{t(`hooks.channels.${hook.channel}`)}</span>
                          </Badge>
                          <Badge
                            variant={hook.active ? 'default' : 'outline'}
                            className="text-[10px] font-normal"
                          >
                            {hook.active
                              ? t('hooks.statusActive')
                              : t('hooks.statusPaused')}
                          </Badge>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={hook.active}
                          aria-label={t('hooks.toggleActiveLabel', {
                            summary: triggerSummary,
                          })}
                          disabled={togglingHookId === hook.id}
                          onClick={() => handleToggleActive(hook)}
                          className={cn(
                            'focus-visible:ring-ring relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                            hook.active ? 'bg-primary' : 'bg-muted-foreground/30',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'bg-card pointer-events-none block h-4 w-4 rounded-full shadow-xs transition-transform',
                              hook.active ? 'translate-x-4' : 'translate-x-0',
                            )}
                          />
                        </button>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="text-muted-foreground hover:text-foreground h-7 w-7"
                          aria-label={t('hooks.editLabel', { summary: triggerSummary })}
                          onClick={() => handleStartEdit(hook)}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="text-muted-foreground hover:bg-destructive/5 hover:text-destructive h-7 w-7"
                          aria-label={t('hooks.deleteLabel', { summary: triggerSummary })}
                          onClick={() => {
                            setDeleteError(null);
                            setPendingDelete(hook);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {hook.recipients.map((recipient) => (
                        <span
                          key={recipient.userId}
                          title={
                            recipient.isMember ? undefined : t('hooks.formerMemberHint')
                          }
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px]',
                            recipient.isMember
                              ? 'border-border bg-muted/40 text-foreground'
                              : 'border-border/60 bg-muted/20 text-muted-foreground',
                          )}
                        >
                          <Avatar className="h-4 w-4 shrink-0" aria-hidden="true">
                            {recipient.avatarUrl ? (
                              <AvatarImage
                                src={recipient.avatarUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                              />
                            ) : null}
                            <AvatarFallback className="text-[8px]">
                              {getInitials(recipient.name)}
                            </AvatarFallback>
                          </Avatar>
                          <span className={cn(!recipient.isMember && 'line-through')}>
                            {recipient.name}
                          </span>
                          {!recipient.isMember && (
                            <span className="text-[10px]">
                              {t('hooks.formerMemberTag')}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {limitReached && (
        <p className="text-muted-foreground text-xs">
          {t('hooks.limitReached', { max: MAX_HOOKS_PER_TASK })}
        </p>
      )}

      <ConfirmActionDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null);
            setDeleteError(null);
          }
        }}
        title={t('hooks.deleteDialogTitle')}
        description={t('hooks.deleteDialogDescription')}
        confirmLabel={t('hooks.deleteConfirm')}
        isPending={deleteHook.isPending}
        errorMessage={deleteError}
        onConfirm={() => {
          if (!pendingDelete) {
            return;
          }
          setDeleteError(null);
          deleteHook.mutate(pendingDelete.id, {
            onSuccess: () => {
              setPendingDelete(null);
            },
            onError: (err) => {
              setDeleteError(translateApiError(err, t).message);
            },
          });
        }}
      />
    </section>
  );
}
