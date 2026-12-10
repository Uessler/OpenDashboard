import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from 'react';
import { History, MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TeamRole } from '@/features/teams/api/teamsApi';
import { ConfirmActionDialog } from '@/features/teams/components/ConfirmActionDialog';
import { isVersionConflictError, translateApiError } from '@/shared/api/problemDetail';
import { formatDateTime } from '@/shared/lib/formatDate';
import { formatRelativeTime } from '@/shared/lib/formatRelativeTime';
import { getInitials } from '@/shared/lib/initials';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Button } from '@/shared/ui/button';
import { ConflictDialog } from '@/shared/ui/conflict-dialog';
import { MarkdownContent } from '@/shared/ui/markdown-content';
import { Skeleton } from '@/shared/ui/skeleton';
import { Textarea } from '@/shared/ui/textarea';
import {
  type Comment,
  useCreateComment,
  useDeleteComment,
  useTaskComments,
  useTaskHistory,
  useUpdateComment,
} from '../api/tasksApi';
import { formatHistoryEntryMessage } from '../lib/formatHistoryEntry';

const MAX_COMMENT_LENGTH = 10_000;

type ActivityTab = 'comments' | 'history';
type MarkdownEditorMode = 'write' | 'preview';

function MarkdownModeTabs({
  mode,
  onChange,
  writeTabId,
  previewTabId,
  panelId,
}: {
  mode: MarkdownEditorMode;
  onChange: (next: MarkdownEditorMode) => void;
  writeTabId: string;
  previewTabId: string;
  panelId: string;
}) {
  const { t } = useTranslation();
  const writeRef = useRef<HTMLButtonElement | null>(null);
  const previewRef = useRef<HTMLButtonElement | null>(null);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    let nextMode: MarkdownEditorMode | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      nextMode = mode === 'write' ? 'preview' : 'write';
    } else if (event.key === 'Home') {
      nextMode = 'write';
    } else if (event.key === 'End') {
      nextMode = 'preview';
    }
    if (!nextMode) {
      return;
    }
    event.preventDefault();
    onChange(nextMode);
    if (nextMode === 'write') {
      writeRef.current?.focus();
    } else {
      previewRef.current?.focus();
    }
  }

  return (
    <div
      role="tablist"
      aria-label={t('markdown.editorTabsLabel')}
      className="border-border bg-muted/60 inline-flex items-center rounded-md border p-0.5"
    >
      <button
        ref={writeRef}
        id={writeTabId}
        type="button"
        role="tab"
        tabIndex={mode === 'write' ? 0 : -1}
        aria-selected={mode === 'write'}
        aria-controls={panelId}
        onClick={() => onChange('write')}
        onKeyDown={handleKeyDown}
        className={cn(
          'focus-visible:ring-ring cursor-pointer rounded px-2 py-0.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
          mode === 'write'
            ? 'bg-card text-foreground'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        {t('markdown.writeTab')}
      </button>
      <button
        ref={previewRef}
        id={previewTabId}
        type="button"
        role="tab"
        tabIndex={mode === 'preview' ? 0 : -1}
        aria-selected={mode === 'preview'}
        aria-controls={panelId}
        onClick={() => onChange('preview')}
        onKeyDown={handleKeyDown}
        className={cn(
          'focus-visible:ring-ring cursor-pointer rounded px-2 py-0.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
          mode === 'preview'
            ? 'bg-card text-foreground'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        {t('markdown.previewTab')}
      </button>
    </div>
  );
}

interface TaskActivitySectionProps {
  taskId: string;
  boardId: string;
  teamId?: string;
  commentCount: number;
  currentUserId?: string;
  myRole?: TeamRole;
}

export function TaskActivitySection({
  taskId,
  boardId,
  teamId,
  commentCount,
  currentUserId,
  myRole,
}: TaskActivitySectionProps) {
  const { t, i18n } = useTranslation();
  const baseId = useId();
  const [activeTab, setActiveTab] = useState<ActivityTab>('comments');
  const commentsTabRef = useRef<HTMLButtonElement | null>(null);
  const historyTabRef = useRef<HTMLButtonElement | null>(null);

  // Comments state
  const [newCommentBody, setNewCommentBody] = useState('');
  const [composeMode, setComposeMode] = useState<MarkdownEditorMode>('write');
  const [commentFormError, setCommentFormError] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editMode, setEditMode] = useState<MarkdownEditorMode>('write');
  const [editError, setEditError] = useState<string | null>(null);
  const [commentConflict, setCommentConflict] = useState<{
    attemptedValue: string;
    message: string;
  } | null>(null);
  const [isReloadingConflict, setIsReloadingConflict] = useState(false);
  const [pendingDeleteComment, setPendingDeleteComment] = useState<Comment | null>(null);
  const [deleteCommentError, setDeleteCommentError] = useState<string | null>(null);

  const commentsQuery = useTaskComments(taskId, activeTab === 'comments');
  const historyQuery = useTaskHistory(taskId, activeTab === 'history');

  const createComment = useCreateComment(boardId, taskId, teamId);
  const updateComment = useUpdateComment(taskId);
  const deleteComment = useDeleteComment(boardId, taskId, teamId);

  const comments = commentsQuery.data ?? [];
  const historyEntries = historyQuery.data ?? [];
  const displayedCommentCount = commentsQuery.data ? comments.length : commentCount;

  function canEditComment(comment: Comment): boolean {
    return Boolean(currentUserId && currentUserId === comment.author.id);
  }

  function canDeleteComment(comment: Comment): boolean {
    return Boolean(
      (currentUserId && currentUserId === comment.author.id) ||
      myRole === 'OWNER' ||
      myRole === 'ADMIN',
    );
  }

  function handleCreateComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newCommentBody.trim();
    if (!trimmed) {
      return;
    }
    setCommentFormError(null);
    createComment.mutate(
      { body: trimmed },
      {
        onSuccess: () => {
          setNewCommentBody('');
          setComposeMode('write');
        },
        onError: (err) => {
          setCommentFormError(translateApiError(err, t).message);
        },
      },
    );
  }

  function startEditing(comment: Comment) {
    setEditingCommentId(comment.id);
    setEditDraft(comment.body);
    setEditMode('write');
    setEditError(null);
  }

  function cancelEditing() {
    setEditingCommentId(null);
    setEditDraft('');
    setEditMode('write');
    setEditError(null);
  }

  function handleSaveEdit(comment: Comment) {
    const trimmed = editDraft.trim();
    if (!trimmed) {
      return;
    }
    if (trimmed === comment.body) {
      cancelEditing();
      return;
    }
    setEditError(null);
    updateComment.mutate(
      {
        commentId: comment.id,
        body: { body: trimmed, version: comment.version },
      },
      {
        onSuccess: () => {
          cancelEditing();
        },
        onError: (err) => {
          const translated = translateApiError(err, t);
          if (isVersionConflictError(err)) {
            setCommentConflict({
              attemptedValue: trimmed,
              message: translated.message,
            });
          } else {
            setEditError(translated.message);
          }
        },
      },
    );
  }

  const commentsTabId = `${baseId}-tab-comments`;
  const historyTabId = `${baseId}-tab-history`;
  const commentsPanelId = `${baseId}-panel-comments`;
  const historyPanelId = `${baseId}-panel-history`;

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    let nextTab: ActivityTab | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      nextTab = activeTab === 'comments' ? 'history' : 'comments';
    } else if (event.key === 'Home') {
      nextTab = 'comments';
    } else if (event.key === 'End') {
      nextTab = 'history';
    }
    if (!nextTab) {
      return;
    }
    event.preventDefault();
    setActiveTab(nextTab);
    if (nextTab === 'comments') {
      commentsTabRef.current?.focus();
    } else {
      historyTabRef.current?.focus();
    }
  }

  return (
    <section aria-labelledby={`${baseId}-heading`} className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 id={`${baseId}-heading`} className="text-foreground text-sm font-semibold">
          {t('tasks.activity.title')}
        </h3>

        <div
          role="tablist"
          aria-label={t('tasks.activity.tabsLabel')}
          className="border-border bg-muted/60 inline-flex items-center rounded-lg border p-0.5"
        >
          <button
            ref={commentsTabRef}
            id={commentsTabId}
            type="button"
            role="tab"
            tabIndex={activeTab === 'comments' ? 0 : -1}
            aria-selected={activeTab === 'comments'}
            aria-controls={commentsPanelId}
            onClick={() => setActiveTab('comments')}
            onKeyDown={handleTabKeyDown}
            className={cn(
              'focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
              activeTab === 'comments'
                ? 'bg-card text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('tasks.activity.commentsTab')}</span>
            {displayedCommentCount > 0 && (
              <span className="text-muted-foreground text-[11px] tabular-nums">
                ({displayedCommentCount})
              </span>
            )}
          </button>

          <button
            ref={historyTabRef}
            id={historyTabId}
            type="button"
            role="tab"
            tabIndex={activeTab === 'history' ? 0 : -1}
            aria-selected={activeTab === 'history'}
            aria-controls={historyPanelId}
            onClick={() => setActiveTab('history')}
            onKeyDown={handleTabKeyDown}
            className={cn(
              'focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
              activeTab === 'history'
                ? 'bg-card text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('tasks.activity.historyTab')}</span>
          </button>
        </div>
      </div>

      {activeTab === 'comments' ? (
        <div
          id={commentsPanelId}
          role="tabpanel"
          aria-labelledby={commentsTabId}
          className="space-y-4"
        >
          {commentsQuery.isPending ? (
            <div className="space-y-2.5">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : commentsQuery.isError ? (
            <div
              role="alert"
              className="border-border flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs"
            >
              <span className="text-muted-foreground">
                {translateApiError(commentsQuery.error, t).message}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void commentsQuery.refetch()}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : comments.length === 0 ? (
            <p className="text-muted-foreground text-xs">{t('tasks.comments.empty')}</p>
          ) : (
            <ul className="space-y-3">
              {comments.map((comment) => {
                const isEditing = editingCommentId === comment.id;
                const editable = canEditComment(comment);
                const deletable = canDeleteComment(comment);

                return (
                  <li
                    key={comment.id}
                    className="border-border bg-card rounded-lg border p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Avatar className="h-6 w-6 shrink-0">
                          {comment.author.avatarUrl ? (
                            <AvatarImage
                              src={comment.author.avatarUrl}
                              alt={t('auth.menu.avatarAlt', {
                                name: comment.author.name,
                              })}
                              referrerPolicy="no-referrer"
                            />
                          ) : null}
                          <AvatarFallback className="text-[10px]">
                            {getInitials(comment.author.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-foreground truncate text-xs font-medium">
                            {comment.author.name}
                          </span>
                          <time
                            dateTime={comment.createdAt}
                            title={formatDateTime(comment.createdAt, i18n.language)}
                            className="text-muted-foreground text-[11px]"
                          >
                            {formatRelativeTime(comment.createdAt, i18n.language)}
                          </time>
                          {comment.editedAt && (
                            <span
                              className="text-muted-foreground text-[11px]"
                              title={formatDateTime(comment.editedAt, i18n.language)}
                            >
                              {t('tasks.comments.edited')}
                            </span>
                          )}
                        </div>
                      </div>

                      {!isEditing && (editable || deletable) && (
                        <div className="flex shrink-0 items-center gap-0.5">
                          {editable && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="text-muted-foreground hover:text-foreground h-7 w-7"
                              aria-label={t('tasks.comments.editLabel')}
                              onClick={() => startEditing(comment)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          )}
                          {deletable && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="text-muted-foreground hover:bg-destructive/5 hover:text-destructive h-7 w-7"
                              aria-label={t('tasks.comments.deleteLabel')}
                              onClick={() => {
                                setDeleteCommentError(null);
                                setPendingDeleteComment(comment);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="mt-2.5 space-y-2">
                        {editError && (
                          <div
                            role="alert"
                            className="border-destructive/25 bg-destructive/5 text-destructive rounded-md border px-2.5 py-1.5 text-xs"
                          >
                            {editError}
                          </div>
                        )}
                        <MarkdownModeTabs
                          mode={editMode}
                          onChange={setEditMode}
                          writeTabId={`${baseId}-edit-${comment.id}-write`}
                          previewTabId={`${baseId}-edit-${comment.id}-preview`}
                          panelId={`${baseId}-edit-${comment.id}-panel`}
                        />
                        <div
                          id={`${baseId}-edit-${comment.id}-panel`}
                          role="tabpanel"
                          aria-labelledby={
                            editMode === 'write'
                              ? `${baseId}-edit-${comment.id}-write`
                              : `${baseId}-edit-${comment.id}-preview`
                          }
                        >
                          {editMode === 'write' ? (
                            <Textarea
                              rows={3}
                              maxLength={MAX_COMMENT_LENGTH}
                              value={editDraft}
                              onChange={(event) => setEditDraft(event.target.value)}
                              aria-label={t('tasks.comments.editInputLabel')}
                              disabled={updateComment.isPending}
                              className="text-sm"
                            />
                          ) : (
                            <div className="border-border bg-muted/20 min-h-[5.25rem] rounded-md border px-3 py-2">
                              {editDraft.trim() ? (
                                <MarkdownContent content={editDraft} />
                              ) : (
                                <p className="text-muted-foreground text-xs">
                                  {t('markdown.emptyPreview')}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={cancelEditing}
                            disabled={updateComment.isPending}
                          >
                            {t('common.cancel')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => handleSaveEdit(comment)}
                            disabled={updateComment.isPending || !editDraft.trim()}
                          >
                            {updateComment.isPending
                              ? t('common.saving')
                              : t('common.save')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <MarkdownContent content={comment.body} className="mt-2" />
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* New comment form */}
          <form onSubmit={handleCreateComment} className="space-y-2">
            {commentFormError && (
              <div
                role="alert"
                className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3 py-2 text-xs"
              >
                {commentFormError}
              </div>
            )}
            <MarkdownModeTabs
              mode={composeMode}
              onChange={setComposeMode}
              writeTabId={`${baseId}-compose-write`}
              previewTabId={`${baseId}-compose-preview`}
              panelId={`${baseId}-compose-panel`}
            />
            <div
              id={`${baseId}-compose-panel`}
              role="tabpanel"
              aria-labelledby={
                composeMode === 'write'
                  ? `${baseId}-compose-write`
                  : `${baseId}-compose-preview`
              }
            >
              {composeMode === 'write' ? (
                <Textarea
                  rows={3}
                  maxLength={MAX_COMMENT_LENGTH}
                  value={newCommentBody}
                  onChange={(event) => setNewCommentBody(event.target.value)}
                  placeholder={t('tasks.comments.inputPlaceholder')}
                  aria-label={t('tasks.comments.inputLabel')}
                  disabled={createComment.isPending}
                  className="text-sm"
                />
              ) : (
                <div className="border-border bg-muted/20 min-h-[5.25rem] rounded-md border px-3 py-2">
                  {newCommentBody.trim() ? (
                    <MarkdownContent content={newCommentBody} />
                  ) : (
                    <p className="text-muted-foreground text-xs">
                      {t('markdown.emptyPreview')}
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                disabled={createComment.isPending || !newCommentBody.trim()}
              >
                {createComment.isPending
                  ? t('tasks.comments.submitting')
                  : t('tasks.comments.submit')}
              </Button>
            </div>
          </form>
        </div>
      ) : (
        <div
          id={historyPanelId}
          role="tabpanel"
          aria-labelledby={historyTabId}
          className="space-y-3"
        >
          {historyQuery.isPending ? (
            <div className="space-y-2.5">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : historyQuery.isError ? (
            <div
              role="alert"
              className="border-border flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs"
            >
              <span className="text-muted-foreground">
                {translateApiError(historyQuery.error, t).message}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void historyQuery.refetch()}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : historyEntries.length === 0 ? (
            <p className="text-muted-foreground text-xs">{t('tasks.history.empty')}</p>
          ) : (
            <ol className="border-border relative ml-2.5 space-y-4 border-l pl-5">
              {historyEntries.map((entry) => (
                <li key={entry.id} className="relative">
                  <span
                    className="border-border bg-card absolute top-1 -left-[1.5625rem] flex h-5 w-5 items-center justify-center rounded-full border"
                    aria-hidden="true"
                  >
                    <Avatar className="h-4 w-4">
                      {entry.actor.avatarUrl ? (
                        <AvatarImage
                          src={entry.actor.avatarUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                        />
                      ) : null}
                      <AvatarFallback className="text-[8px]">
                        {getInitials(entry.actor.name)}
                      </AvatarFallback>
                    </Avatar>
                  </span>
                  <p className="text-foreground text-xs leading-relaxed">
                    {formatHistoryEntryMessage(entry, t, i18n.language)}
                  </p>
                  <time
                    dateTime={entry.at}
                    title={formatDateTime(entry.at, i18n.language)}
                    className="text-muted-foreground mt-0.5 block text-[11px]"
                  >
                    {formatRelativeTime(entry.at, i18n.language)}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      <ConfirmActionDialog
        open={Boolean(pendingDeleteComment)}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteComment(null);
            setDeleteCommentError(null);
          }
        }}
        title={t('tasks.comments.deleteDialogTitle')}
        description={t('tasks.comments.deleteDialogDescription')}
        confirmLabel={t('tasks.comments.deleteConfirm')}
        isPending={deleteComment.isPending}
        errorMessage={deleteCommentError}
        onConfirm={() => {
          if (!pendingDeleteComment) {
            return;
          }
          setDeleteCommentError(null);
          deleteComment.mutate(pendingDeleteComment.id, {
            onSuccess: () => {
              setPendingDeleteComment(null);
            },
            onError: (err) => {
              setDeleteCommentError(translateApiError(err, t).message);
            },
          });
        }}
      />

      <ConflictDialog
        open={Boolean(commentConflict)}
        attemptedValue={commentConflict?.attemptedValue ?? ''}
        description={commentConflict?.message}
        isReloading={isReloadingConflict}
        onCancel={() => setCommentConflict(null)}
        onReload={() => {
          void (async () => {
            setIsReloadingConflict(true);
            try {
              await commentsQuery.refetch();
              setCommentConflict(null);
              cancelEditing();
            } finally {
              setIsReloadingConflict(false);
            }
          })();
        }}
      />
    </section>
  );
}
