import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Pencil, RefreshCw, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCurrentUser } from '@/features/auth/api/authApi';
import {
  boardTasksPrefixKey,
  type Label,
  type Status,
} from '@/features/boards/api/boardsApi';
import { isDueDateOverdue } from '@/features/boards/lib/dueDate';
import { getLabelColorStyle } from '@/features/boards/lib/labelColors';
import { PRIORITY_VALUES } from '@/features/boards/lib/priorityMeta';
import { TaskHooksSection } from '@/features/hooks/components/TaskHooksSection';
import type { Member, TeamRole } from '@/features/teams/api/teamsApi';
import { ConfirmActionDialog } from '@/features/teams/components/ConfirmActionDialog';
import {
  ApiError,
  isVersionConflictError,
  translateApiError,
} from '@/shared/api/problemDetail';
import { formatShortDate } from '@/shared/lib/formatDate';
import { getInitials } from '@/shared/lib/initials';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { ConflictDialog } from '@/shared/ui/conflict-dialog';
import { Input } from '@/shared/ui/input';
import { Label as FormLabel } from '@/shared/ui/label';
import { MarkdownContent } from '@/shared/ui/markdown-content';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Separator } from '@/shared/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/ui/sheet';
import { Skeleton } from '@/shared/ui/skeleton';
import { Textarea } from '@/shared/ui/textarea';
import {
  type Task,
  type TaskPatchRequest,
  type TaskPriority,
  useDeleteTask,
  useMoveTask,
  useTask,
  useUpdateTask,
} from '../api/tasksApi';
import { TaskActivitySection } from './TaskActivitySection';
import { TaskAttachmentsSection } from './TaskAttachmentsSection';
import { TaskSubtasksSection } from './TaskSubtasksSection';

const UNASSIGNED_SENTINEL = '__unassigned__';
const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 20_000;

interface TaskDetailDrawerProps {
  taskId: string | null;
  boardId: string;
  teamId?: string;
  myRole?: TeamRole;
  statuses: Status[];
  labels: Label[];
  members: Member[];
  onClose: () => void;
  onSelectTask: (taskId: string) => void;
}

function TaskEditorBody({
  task,
  boardId,
  teamId,
  currentUserId,
  myRole,
  canDelete,
  statuses,
  labels,
  members,
  hasConflictOpen,
  onConflict,
  onReload,
  onDeleted,
  onSelectTask,
}: {
  task: Task;
  boardId: string;
  teamId?: string;
  currentUserId?: string;
  myRole?: TeamRole;
  canDelete: boolean;
  statuses: Status[];
  labels: Label[];
  members: Member[];
  hasConflictOpen: boolean;
  onConflict: (attemptedValue: string, message: string) => void;
  onReload: () => void;
  onDeleted: () => void;
  onSelectTask: (taskId: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const descId = useId();
  const dueDateId = useId();

  const statusIds = statuses.map((s) => s.id);
  const updateTask = useUpdateTask(boardId, task.id);
  const moveTask = useMoveTask(boardId, statusIds);
  const deleteTask = useDeleteTask(boardId, teamId);

  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [titleBaseVersion, setTitleBaseVersion] = useState<number | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState<string | null>(null);
  const [descriptionBaseVersion, setDescriptionBaseVersion] = useState<number | null>(
    null,
  );
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const title = titleDraft ?? task.title;
  const description = descriptionDraft ?? task.description ?? '';

  const currentStatus = statuses.find((s) => s.id === task.statusId);
  const overdue = isDueDateOverdue(task.dueDate, currentStatus?.category);
  const hasUnsavedTitle = titleDraft !== null && titleDraft.trim() !== task.title;
  const hasUnsavedDescription =
    descriptionDraft !== null && (descriptionDraft.trim() || null) !== task.description;
  const hasExternalUpdate =
    (hasUnsavedTitle && titleBaseVersion !== null && task.version !== titleBaseVersion) ||
    (hasUnsavedDescription &&
      descriptionBaseVersion !== null &&
      task.version !== descriptionBaseVersion);
  const activeLabelIds = task.labels.map((label) => label.id);

  function bumpOwnDraftVersions(fromVersion: number, toVersion: number) {
    setTitleBaseVersion((prev) => (prev === fromVersion ? toVersion : prev));
    setDescriptionBaseVersion((prev) => (prev === fromVersion ? toVersion : prev));
  }

  function patchField(
    patch: Omit<TaskPatchRequest, 'version'>,
    attemptedValue: string,
    options?: {
      version?: number;
      onCommitted?: () => void;
    },
  ) {
    const versionToSend = options?.version ?? task.version;
    setMutationError(null);
    updateTask.mutate(
      { ...patch, version: versionToSend },
      {
        onSuccess: (updated) => {
          bumpOwnDraftVersions(versionToSend, updated.version);
          options?.onCommitted?.();
        },
        onError: (err) => {
          const translated = translateApiError(err, t);
          if (isVersionConflictError(err)) {
            onConflict(attemptedValue, translated.message);
          } else {
            setMutationError(translated.message);
          }
        },
      },
    );
  }

  function handleTitleCommit() {
    if (hasConflictOpen) {
      return;
    }
    const trimmed = title.trim();
    if (!trimmed) {
      setTitleDraft(null);
      setTitleBaseVersion(null);
      return;
    }
    if (trimmed !== task.title) {
      patchField({ title: trimmed }, trimmed, {
        version: titleBaseVersion ?? task.version,
        onCommitted: () => {
          setTitleDraft(null);
          setTitleBaseVersion(null);
        },
      });
    } else {
      setTitleDraft(null);
      setTitleBaseVersion(null);
    }
  }

  function handleStatusChange(nextStatusId: string) {
    if (nextStatusId === task.statusId) {
      return;
    }
    const previousVersion = task.version;
    setMutationError(null);
    moveTask.mutate(
      {
        taskId: task.id,
        statusId: nextStatusId,
        targetIndex: Number.MAX_SAFE_INTEGER,
        parentId: task.parentId,
      },
      {
        onSuccess: (updated) => {
          bumpOwnDraftVersions(previousVersion, updated.version);
        },
        onError: (err) => {
          setMutationError(translateApiError(err, t).message);
        },
      },
    );
  }

  function handleToggleLabel(labelId: string) {
    const nextLabelIds = activeLabelIds.includes(labelId)
      ? activeLabelIds.filter((id) => id !== labelId)
      : [...activeLabelIds, labelId];
    const nextLabelNames = labels
      .filter((label) => nextLabelIds.includes(label.id))
      .map((label) => label.name);
    const attemptedValue = t('conflict.fieldValue', {
      field: t('tasks.fields.labels'),
      value: nextLabelNames.length > 0 ? nextLabelNames.join(', ') : t('common.none'),
    });
    patchField({ labelIds: nextLabelIds }, attemptedValue);
  }

  return (
    <div className="flex flex-1 flex-col overflow-y-auto px-4 py-5 sm:px-6">
      <div className="space-y-6">
        {hasExternalUpdate && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
          >
            <span className="font-medium">{t('tasks.drawer.externalUpdateBanner')}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="bg-card h-7 border-amber-300 text-xs hover:bg-amber-100"
              onClick={onReload}
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>{t('tasks.drawer.externalUpdateReload')}</span>
            </Button>
          </div>
        )}

        {mutationError && (
          <div
            role="alert"
            className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
          >
            {mutationError}
          </div>
        )}

        {/* Title */}
        <div className="space-y-1.5">
          <FormLabel htmlFor={titleId}>{t('tasks.fields.title')}</FormLabel>
          <Input
            id={titleId}
            value={title}
            onChange={(event) => {
              if (titleDraft === null) {
                setTitleBaseVersion(task.version);
              }
              setTitleDraft(event.target.value);
            }}
            onBlur={handleTitleCommit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur();
              }
            }}
            maxLength={MAX_TITLE_LENGTH}
            className="text-base font-medium"
            disabled={updateTask.isPending}
          />
        </div>

        {/* Core fields grid */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <FormLabel>{t('tasks.fields.status')}</FormLabel>
            <Select
              value={task.statusId}
              onValueChange={handleStatusChange}
              disabled={moveTask.isPending}
            >
              <SelectTrigger aria-label={t('tasks.fields.status')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statuses.map((status) => (
                  <SelectItem key={status.id} value={status.id}>
                    {status.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <FormLabel>{t('tasks.fields.priority')}</FormLabel>
            <Select
              value={task.priority}
              onValueChange={(value) =>
                patchField(
                  { priority: value as TaskPriority },
                  t('conflict.fieldValue', {
                    field: t('tasks.fields.priority'),
                    value: t(`tasks.priorities.${value}`),
                  }),
                )
              }
              disabled={updateTask.isPending}
            >
              <SelectTrigger aria-label={t('tasks.fields.priority')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITY_VALUES.map((item) => (
                  <SelectItem key={item} value={item}>
                    {t(`tasks.priorities.${item}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <FormLabel>{t('tasks.fields.assignee')}</FormLabel>
            <Select
              value={task.assignee?.id ?? UNASSIGNED_SENTINEL}
              onValueChange={(value) => {
                const isUnassigned = value === UNASSIGNED_SENTINEL;
                const memberName = isUnassigned
                  ? t('tasks.fields.unassigned')
                  : (members.find((m) => m.userId === value)?.name ?? value);
                patchField(
                  { assigneeId: isUnassigned ? null : value },
                  t('conflict.fieldValue', {
                    field: t('tasks.fields.assignee'),
                    value: memberName,
                  }),
                );
              }}
              disabled={updateTask.isPending}
            >
              <SelectTrigger aria-label={t('tasks.fields.assignee')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNASSIGNED_SENTINEL}>
                  {t('tasks.fields.unassigned')}
                </SelectItem>
                {members.map((member) => (
                  <SelectItem key={member.userId} value={member.userId}>
                    {member.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <FormLabel htmlFor={dueDateId}>{t('tasks.fields.dueDate')}</FormLabel>
              {overdue && (
                <Badge className="border-red-200 bg-red-50 text-[10px] text-red-800">
                  {t('tasks.drawer.overdue')}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Input
                id={dueDateId}
                type="date"
                value={task.dueDate ?? ''}
                onChange={(event) => {
                  const nextDue = event.target.value || null;
                  patchField(
                    { dueDate: nextDue },
                    t('conflict.fieldValue', {
                      field: t('tasks.fields.dueDate'),
                      value: nextDue ?? t('common.none'),
                    }),
                  );
                }}
                disabled={updateTask.isPending}
                className={cn(overdue && 'border-red-300 text-red-700')}
              />
              {task.dueDate && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-foreground h-9 w-9 shrink-0"
                  aria-label={t('common.clear')}
                  disabled={updateTask.isPending}
                  onClick={() =>
                    patchField(
                      { dueDate: null },
                      t('conflict.fieldValue', {
                        field: t('tasks.fields.dueDate'),
                        value: t('common.none'),
                      }),
                    )
                  }
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Labels */}
        {labels.length > 0 && (
          <div className="space-y-2">
            <FormLabel>{t('tasks.fields.labels')}</FormLabel>
            <div className="flex flex-wrap gap-1.5">
              {labels.map((label) => {
                const selected = activeLabelIds.includes(label.id);
                const style = getLabelColorStyle(label.color);
                return (
                  <button
                    key={label.id}
                    type="button"
                    role="checkbox"
                    aria-checked={selected}
                    disabled={updateTask.isPending}
                    onClick={() => handleToggleLabel(label.id)}
                    className={cn(
                      'focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all focus-visible:ring-2 focus-visible:outline-none',
                      selected
                        ? cn(style.pill, 'ring-primary/40 ring-1')
                        : 'border-border bg-card text-muted-foreground hover:bg-muted',
                    )}
                  >
                    <span
                      className={cn('h-1.5 w-1.5 rounded-full', style.dot)}
                      aria-hidden="true"
                    />
                    <span>{label.name}</span>
                    {selected && <Check className="h-3 w-3" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Description */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            {isEditingDescription ? (
              <FormLabel htmlFor={descId}>{t('tasks.fields.description')}</FormLabel>
            ) : (
              <span className="text-foreground text-sm font-medium">
                {t('tasks.fields.description')}
              </span>
            )}
            {!isEditingDescription && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-foreground h-7 gap-1 px-2 text-xs"
                aria-label={t('tasks.fields.editDescriptionLabel')}
                onClick={() => {
                  if (descriptionDraft === null) {
                    setDescriptionBaseVersion(task.version);
                    setDescriptionDraft(task.description ?? '');
                  }
                  setIsEditingDescription(true);
                }}
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                <span>{t('common.edit')}</span>
              </Button>
            )}
          </div>

          {isEditingDescription ? (
            <>
              <Textarea
                id={descId}
                rows={5}
                maxLength={MAX_DESCRIPTION_LENGTH}
                value={description}
                onChange={(event) => {
                  if (descriptionDraft === null) {
                    setDescriptionBaseVersion(task.version);
                  }
                  setDescriptionDraft(event.target.value);
                }}
                placeholder={t('tasks.fields.descriptionPlaceholder')}
                disabled={updateTask.isPending}
                autoFocus
              />
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDescriptionDraft(null);
                    setDescriptionBaseVersion(null);
                    setIsEditingDescription(false);
                  }}
                  disabled={updateTask.isPending}
                >
                  {t('common.cancel')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const trimmed = description.trim();
                    const normalized = trimmed || null;
                    if (normalized === task.description) {
                      setDescriptionDraft(null);
                      setDescriptionBaseVersion(null);
                      setIsEditingDescription(false);
                      return;
                    }
                    patchField({ description: normalized }, trimmed || t('common.none'), {
                      version: descriptionBaseVersion ?? task.version,
                      onCommitted: () => {
                        setDescriptionDraft(null);
                        setDescriptionBaseVersion(null);
                        setIsEditingDescription(false);
                      },
                    });
                  }}
                  disabled={updateTask.isPending}
                >
                  {updateTask.isPending ? t('common.saving') : t('common.save')}
                </Button>
              </div>
            </>
          ) : task.description ? (
            <div
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('a')) {
                  return;
                }
                if (descriptionDraft === null) {
                  setDescriptionBaseVersion(task.version);
                  setDescriptionDraft(task.description ?? '');
                }
                setIsEditingDescription(true);
              }}
              className="border-border hover:border-primary/40 bg-card min-h-[4.5rem] cursor-text rounded-lg border px-3.5 py-2.5 transition-colors"
            >
              <MarkdownContent content={task.description} />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (descriptionDraft === null) {
                  setDescriptionBaseVersion(task.version);
                  setDescriptionDraft('');
                }
                setIsEditingDescription(true);
              }}
              className="border-border hover:border-primary/40 bg-card text-muted-foreground focus-visible:ring-ring block w-full cursor-text rounded-lg border border-dashed px-3.5 py-3 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              {t('tasks.fields.descriptionEmpty')}
            </button>
          )}
        </div>

        <Separator />

        {/* Subtasks (top-level tasks only) */}
        {!task.parentId && (
          <>
            <TaskSubtasksSection
              taskId={task.id}
              boardId={boardId}
              teamId={teamId}
              statuses={statuses}
              onSelectTask={onSelectTask}
            />
            <Separator />
          </>
        )}

        {/* Attachments */}
        <TaskAttachmentsSection
          taskId={task.id}
          boardId={boardId}
          currentUserId={currentUserId}
          myRole={myRole}
        />

        {/* Notification hooks (creator only) */}
        {currentUserId && currentUserId === task.creatorId && (
          <>
            <Separator />
            <TaskHooksSection
              taskId={task.id}
              statuses={statuses}
              members={members}
              currentUserId={currentUserId}
            />
          </>
        )}

        <Separator />

        {/* Activity (Comments & History) */}
        <TaskActivitySection
          taskId={task.id}
          boardId={boardId}
          commentCount={task.commentCount}
          currentUserId={currentUserId}
          myRole={myRole}
        />

        <Separator />

        {/* Metadata */}
        <dl className="grid gap-3 text-xs sm:grid-cols-3">
          <div className="space-y-1">
            <dt className="text-muted-foreground">{t('tasks.fields.creator')}</dt>
            <dd className="text-foreground flex items-center gap-1.5 font-medium">
              <Avatar className="h-5 w-5">
                {task.creator.avatarUrl ? (
                  <AvatarImage
                    src={task.creator.avatarUrl}
                    alt={t('auth.menu.avatarAlt', { name: task.creator.name })}
                    referrerPolicy="no-referrer"
                  />
                ) : null}
                <AvatarFallback className="text-[9px]">
                  {getInitials(task.creator.name)}
                </AvatarFallback>
              </Avatar>
              <span className="truncate">{task.creator.name}</span>
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-muted-foreground">{t('tasks.fields.createdAt')}</dt>
            <dd className="text-foreground font-medium">
              {formatShortDate(task.createdAt, i18n.language)}
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-muted-foreground">{t('tasks.fields.updatedAt')}</dt>
            <dd className="text-foreground font-medium">
              {formatShortDate(task.updatedAt, i18n.language)}
            </dd>
          </div>
        </dl>

        {canDelete && (
          <div className="border-border border-t pt-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-destructive/5 hover:text-destructive"
              onClick={() => {
                setDeleteError(null);
                setDeleteDialogOpen(true);
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>{t('tasks.drawer.deleteButton')}</span>
            </Button>
          </div>
        )}
      </div>

      <ConfirmActionDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setDeleteError(null);
        }}
        title={t('tasks.drawer.deleteDialogTitle')}
        description={
          task.subtaskCount > 0
            ? t('tasks.drawer.deleteWithSubtasksDescription', {
                number: task.number,
                title: task.title,
                count: task.subtaskCount,
              })
            : t('tasks.drawer.deleteDialogDescription', {
                number: task.number,
                title: task.title,
              })
        }
        confirmLabel={t('tasks.drawer.deleteConfirm')}
        isPending={deleteTask.isPending}
        errorMessage={deleteError}
        onConfirm={() => {
          setDeleteError(null);
          deleteTask.mutate(task.id, {
            onSuccess: () => {
              setDeleteDialogOpen(false);
              onDeleted();
            },
            onError: (err) => setDeleteError(translateApiError(err, t).message),
          });
        }}
      />
    </div>
  );
}

export function TaskDetailDrawer({
  taskId,
  boardId,
  teamId,
  myRole,
  statuses,
  labels,
  members,
  onClose,
  onSelectTask,
}: TaskDetailDrawerProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: currentUser } = useCurrentUser();
  const { data: task, isPending, isError, error, refetch, isFetching } = useTask(taskId);

  const [conflictState, setConflictState] = useState<{
    taskId: string;
    attemptedValue: string;
    message: string;
  } | null>(null);
  const [syncToken, setSyncToken] = useState(0);
  const [isReloadingConflict, setIsReloadingConflict] = useState(false);

  const activeConflict =
    conflictState && conflictState.taskId === taskId ? conflictState : null;

  const canDelete = Boolean(
    task &&
    (currentUser?.id === task.creatorId || myRole === 'OWNER' || myRole === 'ADMIN'),
  );

  function handleConflict(attemptedValue: string, message: string) {
    if (!taskId) {
      return;
    }
    setConflictState({ taskId, attemptedValue, message });
  }

  async function handleReload() {
    setIsReloadingConflict(true);
    try {
      await refetch();
      void queryClient.invalidateQueries({ queryKey: boardTasksPrefixKey(boardId) });
      setConflictState(null);
      setSyncToken((prev) => prev + 1);
    } finally {
      setIsReloadingConflict(false);
    }
  }

  return (
    <>
      <Sheet
        open={Boolean(taskId)}
        onOpenChange={(open) => {
          if (!open) {
            setConflictState(null);
            onClose();
          }
        }}
      >
        <SheetContent closeLabel={t('common.close')}>
          <SheetHeader>
            {task?.parent && (
              <button
                type="button"
                onClick={() => onSelectTask(task.parent!.id)}
                aria-label={t('tasks.drawer.parentLinkLabel', {
                  number: task.parent.number,
                  title: task.parent.title,
                })}
                className="text-muted-foreground hover:text-primary focus-visible:ring-ring inline-flex max-w-full cursor-pointer items-center gap-1 self-start rounded-sm text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="shrink-0 font-mono tabular-nums">
                  #{task.parent.number}
                </span>{' '}
                <span className="truncate">{task.parent.title}</span>
              </button>
            )}
            <SheetTitle className="text-muted-foreground font-mono text-sm font-medium">
              {task ? `#${task.number}` : t('tasks.drawer.loading')}
            </SheetTitle>
            <SheetDescription className="sr-only">
              {task ? task.title : t('tasks.drawer.loading')}
            </SheetDescription>
          </SheetHeader>

          {isPending ? (
            <div className="space-y-4 p-6">
              <Skeleton className="h-10 w-full" />
              <div className="grid grid-cols-2 gap-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
              <Skeleton className="h-28 w-full" />
            </div>
          ) : isError || !task ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-muted-foreground text-sm" role="alert">
                {error instanceof ApiError && error.status === 404
                  ? t('tasks.drawer.notFound')
                  : translateApiError(error, t).message}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetch()}
                disabled={isFetching}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : (
            <TaskEditorBody
              key={`${task.id}:${syncToken}`}
              task={task}
              boardId={boardId}
              teamId={teamId}
              currentUserId={currentUser?.id}
              myRole={myRole}
              canDelete={canDelete}
              statuses={statuses}
              labels={labels}
              members={members}
              hasConflictOpen={Boolean(activeConflict)}
              onConflict={handleConflict}
              onReload={() => void handleReload()}
              onDeleted={() => {
                setConflictState(null);
                onClose();
              }}
              onSelectTask={onSelectTask}
            />
          )}
        </SheetContent>
      </Sheet>

      <ConflictDialog
        open={Boolean(activeConflict)}
        attemptedValue={activeConflict?.attemptedValue ?? ''}
        description={activeConflict?.message}
        isReloading={isReloadingConflict}
        onCancel={() => setConflictState(null)}
        onReload={() => void handleReload()}
      />
    </>
  );
}
