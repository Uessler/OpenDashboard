import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Clock, Pencil, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatLocalDate, getTodayIsoLocalDate } from '@/features/boards/lib/dueDate';
import type { TeamRole } from '@/features/teams/api/teamsApi';
import { ConfirmActionDialog } from '@/features/teams/components/ConfirmActionDialog';
import { isVersionConflictError, translateApiError } from '@/shared/api/problemDetail';
import {
  type DurationParseErrorCode,
  formatDuration,
  MAX_DURATION_MINUTES,
  parseDurationDetailed,
} from '@/shared/lib/duration';
import { getInitials } from '@/shared/lib/initials';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Button } from '@/shared/ui/button';
import { ConflictDialog } from '@/shared/ui/conflict-dialog';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Skeleton } from '@/shared/ui/skeleton';
import {
  type TimeEntry,
  useCreateTimeEntry,
  useDeleteTimeEntry,
  useTaskTime,
  useUpdateTimeEntry,
} from '../api/tasksApi';

const MAX_NOTE_LENGTH = 500;
const INITIAL_VISIBLE_ENTRIES = 5;
const QUICK_PRESET_MINUTES = [15, 30, 60, 120] as const;

type FieldErrorTarget = 'duration' | 'date' | 'general';

interface EditingEntrySnapshot {
  id: string;
  version: number;
  originalMinutes: number;
  originalWorkedOn: string;
  originalNote: string | null;
}

type PendingFocusTarget =
  | { type: 'edit-duration' }
  | { type: 'edit-button'; entryId: string }
  | { type: 'create-duration' }
  | { type: 'after-delete'; fallbackEntryId: string | null };

interface TaskTimeSectionProps {
  taskId: string;
  parentId?: string | null;
  teamId?: string;
  currentUserId?: string;
  myRole?: TeamRole;
}

function getDurationErrorMessage(
  error: DurationParseErrorCode,
  t: ReturnType<typeof useTranslation>['t'],
): string {
  switch (error) {
    case 'missing_unit':
      return t('tasks.time.validation.missingUnit');
    case 'out_of_range':
      return t('tasks.time.validation.outOfRange');
    case 'empty':
      return t('tasks.time.validation.required');
    case 'invalid_format':
      return t('tasks.time.validation.invalidFormat');
  }
}

export function TaskTimeSection({
  taskId,
  parentId,
  teamId,
  currentUserId,
  myRole,
}: TaskTimeSectionProps) {
  const { t, i18n } = useTranslation();
  const baseId = useId();

  const headingId = `${baseId}-heading`;
  const durationInputId = `${baseId}-duration`;
  const dateInputId = `${baseId}-date`;
  const noteInputId = `${baseId}-note`;
  const formErrorId = `${baseId}-form-error`;

  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const createDurationInputRef = useRef<HTMLInputElement | null>(null);
  const editDurationInputRef = useRef<HTMLInputElement | null>(null);
  const editButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const deleteButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingFocusRef = useRef<PendingFocusTarget | null>(null);
  const afterDeleteFocusRef = useRef<{ fallbackEntryId: string | null } | null>(null);

  const timeQuery = useTaskTime(taskId);
  const createTimeEntry = useCreateTimeEntry(taskId, parentId, teamId);
  const updateTimeEntry = useUpdateTimeEntry(taskId, parentId, teamId);
  const deleteTimeEntry = useDeleteTimeEntry(taskId, parentId, teamId);

  // Create form state
  const [durationText, setDurationText] = useState('');
  const [workedOn, setWorkedOn] = useState(() => getTodayIsoLocalDate());
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formErrorField, setFormErrorField] = useState<FieldErrorTarget | null>(null);
  const [showAll, setShowAll] = useState(false);

  // Inline edit state (keeps immutable version + original values snapshot from startEditing)
  const [editingEntry, setEditingEntry] = useState<EditingEntrySnapshot | null>(null);
  const [editDurationText, setEditDurationText] = useState('');
  const [editWorkedOn, setEditWorkedOn] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editErrorField, setEditErrorField] = useState<FieldErrorTarget | null>(null);
  const [conflictState, setConflictState] = useState<{
    attemptedValue: string;
    message: string;
  } | null>(null);
  const [isReloadingConflict, setIsReloadingConflict] = useState(false);

  // Delete state
  const [pendingDelete, setPendingDelete] = useState<TimeEntry | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const liveParsed = parseDurationDetailed(durationText);
  const editLiveParsed = parseDurationDetailed(editDurationText);

  const taskTime = timeQuery.data;
  const entries = taskTime?.entries ?? [];
  const visibleEntries = showAll ? entries : entries.slice(0, INITIAL_VISIBLE_ENTRIES);

  const isEditingEntryRemoved = Boolean(
    editingEntry &&
    timeQuery.data !== undefined &&
    !entries.some((item) => item.id === editingEntry.id),
  );
  const activeEditingId = isEditingEntryRemoved ? null : (editingEntry?.id ?? null);

  function focusEntryOrHeading(fallbackEntryId: string | null) {
    if (fallbackEntryId) {
      const target =
        editButtonRefs.current.get(fallbackEntryId) ??
        deleteButtonRefs.current.get(fallbackEntryId);
      if (target) {
        target.focus({ preventScroll: true });
        return;
      }
    }
    headingRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) {
      return;
    }
    pendingFocusRef.current = null;
    if (target.type === 'edit-duration') {
      editDurationInputRef.current?.focus();
    } else if (target.type === 'edit-button') {
      editButtonRefs.current.get(target.entryId)?.focus({ preventScroll: true });
    } else if (target.type === 'create-duration') {
      createDurationInputRef.current?.focus();
    } else if (target.type === 'after-delete') {
      focusEntryOrHeading(target.fallbackEntryId);
    }
  }, [activeEditingId, entries.length]);

  function canEditEntry(entry: TimeEntry): boolean {
    return Boolean(currentUserId && currentUserId === entry.user.id);
  }

  function canDeleteEntry(entry: TimeEntry): boolean {
    return Boolean(
      (currentUserId && currentUserId === entry.user.id) ||
      myRole === 'OWNER' ||
      myRole === 'ADMIN',
    );
  }

  function handleQuickAdd(deltaMinutes: number) {
    if (!durationText.trim()) {
      setFormError(null);
      setFormErrorField(null);
      setDurationText(formatDuration(deltaMinutes));
      return;
    }

    const current = parseDurationDetailed(durationText);
    if (current.minutes === null) {
      setFormError(getDurationErrorMessage(current.error, t));
      setFormErrorField('duration');
      return;
    }

    setFormError(null);
    setFormErrorField(null);
    const nextMinutes = Math.min(current.minutes + deltaMinutes, MAX_DURATION_MINUTES);
    setDurationText(formatDuration(nextMinutes));
  }

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseDurationDetailed(durationText);
    if (parsed.minutes === null) {
      setFormError(getDurationErrorMessage(parsed.error, t));
      setFormErrorField('duration');
      return;
    }
    if (!workedOn) {
      setFormError(t('tasks.time.validation.dateRequired'));
      setFormErrorField('date');
      return;
    }

    const trimmedNote = note.trim();
    setFormError(null);
    setFormErrorField(null);
    if (isEditingEntryRemoved) {
      setEditingEntry(null);
    }
    createTimeEntry.mutate(
      {
        minutes: parsed.minutes,
        workedOn,
        note: trimmedNote || null,
      },
      {
        onSuccess: () => {
          setDurationText('');
          setNote('');
          pendingFocusRef.current = { type: 'create-duration' };
          createDurationInputRef.current?.focus();
        },
        onError: (err) => {
          setFormError(translateApiError(err, t).message);
          setFormErrorField('general');
        },
      },
    );
  }

  function startEditing(entry: TimeEntry) {
    pendingFocusRef.current = { type: 'edit-duration' };
    setEditingEntry({
      id: entry.id,
      version: entry.version,
      originalMinutes: entry.minutes,
      originalWorkedOn: entry.workedOn,
      originalNote: entry.note,
    });
    setEditDurationText(formatDuration(entry.minutes));
    setEditWorkedOn(entry.workedOn);
    setEditNote(entry.note ?? '');
    setEditError(null);
    setEditErrorField(null);
  }

  function cancelEditing(options?: { restoreFocus?: boolean }) {
    const previousId = editingEntry?.id ?? null;
    if (options?.restoreFocus && previousId) {
      pendingFocusRef.current = { type: 'edit-button', entryId: previousId };
    }
    setEditingEntry(null);
    setEditDurationText('');
    setEditWorkedOn('');
    setEditNote('');
    setEditError(null);
    setEditErrorField(null);
  }

  function handleSaveEdit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!editingEntry || isEditingEntryRemoved) {
      return;
    }

    const parsed = parseDurationDetailed(editDurationText);
    if (parsed.minutes === null) {
      setEditError(getDurationErrorMessage(parsed.error, t));
      setEditErrorField('duration');
      return;
    }
    if (!editWorkedOn) {
      setEditError(t('tasks.time.validation.dateRequired'));
      setEditErrorField('date');
      return;
    }

    const trimmedNote = editNote.trim();
    const normalizedNote = trimmedNote || null;
    if (
      parsed.minutes === editingEntry.originalMinutes &&
      editWorkedOn === editingEntry.originalWorkedOn &&
      normalizedNote === editingEntry.originalNote
    ) {
      cancelEditing({ restoreFocus: true });
      return;
    }

    const formattedDuration = formatDuration(parsed.minutes);
    const formattedDate = formatLocalDate(editWorkedOn, i18n.language);
    const attemptedValue = normalizedNote
      ? t('tasks.time.conflictAttemptedWithNote', {
          duration: formattedDuration,
          date: formattedDate,
          note: normalizedNote,
        })
      : t('tasks.time.conflictAttempted', {
          duration: formattedDuration,
          date: formattedDate,
        });

    setEditError(null);
    setEditErrorField(null);
    updateTimeEntry.mutate(
      {
        timeEntryId: editingEntry.id,
        body: {
          minutes: parsed.minutes,
          workedOn: editWorkedOn,
          note: normalizedNote,
          version: editingEntry.version,
        },
      },
      {
        onSuccess: () => {
          cancelEditing({ restoreFocus: true });
        },
        onError: (err) => {
          const translated = translateApiError(err, t);
          if (isVersionConflictError(err)) {
            setConflictState({
              attemptedValue,
              message: translated.message,
            });
          } else {
            setEditError(translated.message);
            setEditErrorField('general');
          }
        },
      },
    );
  }

  function handleEditFormKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelEditing({ restoreFocus: true });
    }
  }

  const createDurationHasError = Boolean(
    formError && (formErrorField === 'duration' || formErrorField === 'general'),
  );
  const createDateHasError = Boolean(
    formError && (formErrorField === 'date' || formErrorField === 'general'),
  );

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3
          ref={headingRef}
          id={headingId}
          tabIndex={-1}
          className="text-foreground inline-flex items-center gap-1.5 text-sm font-semibold focus:outline-none"
        >
          <Clock className="text-muted-foreground h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('tasks.time.title')}</span>
        </h3>

        {taskTime && (
          <span className="text-foreground text-sm font-semibold tabular-nums">
            {formatDuration(taskTime.totalMinutes)}
          </span>
        )}
      </div>

      {taskTime && taskTime.subtaskMinutes > 0 && (
        <p className="text-muted-foreground text-xs">
          {t('tasks.time.breakdown', {
            own: formatDuration(taskTime.ownMinutes),
            subtasks: formatDuration(taskTime.subtaskMinutes),
          })}
        </p>
      )}

      {isEditingEntryRemoved && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span>{t('tasks.time.entryRemovedWhileEditing')}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0 text-amber-900 hover:bg-amber-100"
            aria-label={t('common.dismiss')}
            onClick={() => cancelEditing()}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      )}

      {/* Compact log form */}
      <form
        onSubmit={handleCreateSubmit}
        noValidate
        className="border-border bg-muted/25 space-y-3 rounded-lg border p-3"
      >
        <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="space-y-1">
            <div className="flex min-h-5 items-center justify-between gap-2">
              <Label htmlFor={durationInputId} className="text-xs">
                {t('tasks.time.durationLabel')}
              </Label>
              {liveParsed.minutes !== null && (
                <span
                  aria-live="polite"
                  className="text-primary text-xs font-medium tabular-nums"
                >
                  {t('tasks.time.parsedPreview', {
                    duration: formatDuration(liveParsed.minutes),
                  })}
                </span>
              )}
            </div>
            <Input
              ref={createDurationInputRef}
              id={durationInputId}
              value={durationText}
              aria-invalid={createDurationHasError || undefined}
              aria-describedby={createDurationHasError ? formErrorId : undefined}
              onChange={(event) => {
                setDurationText(event.target.value);
                if (formError) {
                  setFormError(null);
                  setFormErrorField(null);
                }
              }}
              placeholder={t('tasks.time.durationPlaceholder')}
              disabled={createTimeEntry.isPending}
              className="bg-card h-10"
            />
          </div>

          <div className="space-y-1">
            <div className="flex min-h-5 items-center justify-between gap-2">
              <Label htmlFor={dateInputId} className="text-xs">
                {t('tasks.time.dateLabel')}
              </Label>
            </div>
            <Input
              id={dateInputId}
              type="date"
              value={workedOn}
              aria-invalid={createDateHasError || undefined}
              aria-describedby={createDateHasError ? formErrorId : undefined}
              onChange={(event) => {
                setWorkedOn(event.target.value);
                if (formError) {
                  setFormError(null);
                  setFormErrorField(null);
                }
              }}
              disabled={createTimeEntry.isPending}
              className="bg-card h-10"
            />
          </div>
        </div>

        {/* Quick-add presets */}
        <div
          role="group"
          aria-label={t('tasks.time.quickAddGroupLabel')}
          className="flex flex-wrap items-center gap-1.5"
        >
          {QUICK_PRESET_MINUTES.map((minutes) => {
            const label = formatDuration(minutes);
            return (
              <Button
                key={minutes}
                type="button"
                variant="outline"
                size="sm"
                className="bg-card h-10 min-w-[3.25rem] px-2.5 text-xs tabular-nums sm:h-8"
                disabled={createTimeEntry.isPending}
                onClick={() => handleQuickAdd(minutes)}
              >
                <span>{label}</span>
                <span className="sr-only">{t('tasks.time.quickAddSuffix')}</span>
              </Button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor={noteInputId} className="sr-only">
              {t('tasks.time.noteLabel')}
            </Label>
            <Input
              id={noteInputId}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={MAX_NOTE_LENGTH}
              placeholder={t('tasks.time.notePlaceholder')}
              disabled={createTimeEntry.isPending}
              className="bg-card h-10"
            />
          </div>

          <Button
            type="submit"
            size="sm"
            className="h-10 shrink-0 px-4"
            disabled={createTimeEntry.isPending}
          >
            {createTimeEntry.isPending
              ? t('tasks.time.submitting')
              : t('tasks.time.submit')}
          </Button>
        </div>

        {formError && (
          <p id={formErrorId} role="alert" className="text-destructive text-xs">
            {formError}
          </p>
        )}
      </form>

      {/* Entries list */}
      {timeQuery.isPending ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
        </div>
      ) : timeQuery.isError ? (
        <div
          role="alert"
          className="border-border flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs"
        >
          <span className="text-muted-foreground">
            {translateApiError(timeQuery.error, t).message}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void timeQuery.refetch()}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : entries.length === 0 ? (
        <p className="text-muted-foreground text-xs">{t('tasks.time.empty')}</p>
      ) : (
        <div className="space-y-2">
          <ul className="divide-border/60 border-border divide-y rounded-lg border">
            {visibleEntries.map((entry) => {
              const isEditing = activeEditingId === entry.id;
              const editDurationId = `${baseId}-edit-duration-${entry.id}`;
              const editDateId = `${baseId}-edit-date-${entry.id}`;
              const editNoteId = `${baseId}-edit-note-${entry.id}`;
              const editErrorId = `${baseId}-edit-error-${entry.id}`;
              const isOwnEntry = Boolean(
                currentUserId && currentUserId === entry.user.id,
              );
              const formattedDuration = formatDuration(entry.minutes);
              const formattedDate = formatLocalDate(entry.workedOn, i18n.language);
              const editDurationHasError = Boolean(
                editError &&
                (editErrorField === 'duration' || editErrorField === 'general'),
              );
              const editDateHasError = Boolean(
                editError && (editErrorField === 'date' || editErrorField === 'general'),
              );

              return (
                <li key={entry.id} className="px-3 py-2.5">
                  {isEditing ? (
                    <form
                      onSubmit={handleSaveEdit}
                      onKeyDown={handleEditFormKeyDown}
                      data-inline-edit
                      noValidate
                      className="space-y-2.5"
                    >
                      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                        <div className="space-y-1">
                          <div className="flex min-h-5 items-center justify-between gap-2">
                            <Label htmlFor={editDurationId} className="text-xs">
                              {t('tasks.time.durationLabel')}
                            </Label>
                            {editLiveParsed.minutes !== null && (
                              <span className="text-primary text-xs font-medium tabular-nums">
                                {t('tasks.time.parsedPreview', {
                                  duration: formatDuration(editLiveParsed.minutes),
                                })}
                              </span>
                            )}
                          </div>
                          <Input
                            ref={editDurationInputRef}
                            id={editDurationId}
                            value={editDurationText}
                            aria-invalid={editDurationHasError || undefined}
                            aria-describedby={
                              editDurationHasError ? editErrorId : undefined
                            }
                            onChange={(event) => {
                              setEditDurationText(event.target.value);
                              if (editError) {
                                setEditError(null);
                                setEditErrorField(null);
                              }
                            }}
                            disabled={updateTimeEntry.isPending}
                            className="h-10"
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex min-h-5 items-center justify-between gap-2">
                            <Label htmlFor={editDateId} className="text-xs">
                              {t('tasks.time.dateLabel')}
                            </Label>
                          </div>
                          <Input
                            id={editDateId}
                            type="date"
                            value={editWorkedOn}
                            aria-invalid={editDateHasError || undefined}
                            aria-describedby={editDateHasError ? editErrorId : undefined}
                            onChange={(event) => {
                              setEditWorkedOn(event.target.value);
                              if (editError) {
                                setEditError(null);
                                setEditErrorField(null);
                              }
                            }}
                            disabled={updateTimeEntry.isPending}
                            className="h-10"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={editNoteId} className="sr-only">
                          {t('tasks.time.noteLabel')}
                        </Label>
                        <Input
                          id={editNoteId}
                          value={editNote}
                          onChange={(event) => setEditNote(event.target.value)}
                          maxLength={MAX_NOTE_LENGTH}
                          placeholder={t('tasks.time.notePlaceholder')}
                          disabled={updateTimeEntry.isPending}
                          className="h-10"
                        />
                      </div>

                      {editError && (
                        <p
                          id={editErrorId}
                          role="alert"
                          className="text-destructive text-xs"
                        >
                          {editError}
                        </p>
                      )}

                      <div className="flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-10 sm:h-8"
                          onClick={() => cancelEditing({ restoreFocus: true })}
                          disabled={updateTimeEntry.isPending}
                        >
                          {t('common.cancel')}
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          className="h-10 sm:h-8"
                          disabled={updateTimeEntry.isPending}
                        >
                          {updateTimeEntry.isPending
                            ? t('common.saving')
                            : t('common.save')}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Avatar className="mt-0.5 h-6 w-6 shrink-0">
                          {entry.user.avatarUrl ? (
                            <AvatarImage
                              src={entry.user.avatarUrl}
                              alt={t('auth.menu.avatarAlt', { name: entry.user.name })}
                              referrerPolicy="no-referrer"
                            />
                          ) : null}
                          <AvatarFallback className="text-[10px]">
                            {getInitials(entry.user.name)}
                          </AvatarFallback>
                        </Avatar>

                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                            <span className="text-foreground font-medium">
                              {entry.user.name}
                            </span>
                            <span className="text-foreground font-semibold tabular-nums">
                              {formattedDuration}
                            </span>
                            <time
                              dateTime={entry.workedOn}
                              className="text-muted-foreground tabular-nums"
                            >
                              {formattedDate}
                            </time>
                          </div>
                          {entry.note && (
                            <p className="text-muted-foreground text-xs break-words">
                              {entry.note}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        {canEditEntry(entry) && (
                          <Button
                            ref={(node) => {
                              if (node) {
                                editButtonRefs.current.set(entry.id, node);
                              } else {
                                editButtonRefs.current.delete(entry.id);
                              }
                            }}
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground hover:text-foreground h-10 w-10 sm:h-8 sm:w-8"
                            aria-label={t('tasks.time.editLabel', {
                              duration: formattedDuration,
                              date: formattedDate,
                            })}
                            onClick={() => startEditing(entry)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        )}
                        {canDeleteEntry(entry) && (
                          <Button
                            ref={(node) => {
                              if (node) {
                                deleteButtonRefs.current.set(entry.id, node);
                              } else {
                                deleteButtonRefs.current.delete(entry.id);
                              }
                            }}
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground hover:bg-destructive/5 hover:text-destructive h-10 w-10 sm:h-8 sm:w-8"
                            aria-label={
                              isOwnEntry
                                ? t('tasks.time.deleteLabel', {
                                    duration: formattedDuration,
                                    date: formattedDate,
                                  })
                                : t('tasks.time.deleteOtherLabel', {
                                    duration: formattedDuration,
                                    user: entry.user.name,
                                    date: formattedDate,
                                  })
                            }
                            onClick={() => {
                              setDeleteError(null);
                              afterDeleteFocusRef.current = null;
                              setPendingDelete(entry);
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {!showAll && entries.length > INITIAL_VISIBLE_ENTRIES && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-foreground h-10 w-full text-xs sm:h-8"
              onClick={() => setShowAll(true)}
            >
              {t('tasks.time.showAll', { count: entries.length })}
            </Button>
          )}
        </div>
      )}

      <ConflictDialog
        open={Boolean(conflictState) && !isEditingEntryRemoved}
        attemptedValue={conflictState?.attemptedValue ?? ''}
        description={conflictState?.message}
        isReloading={isReloadingConflict}
        onCancel={() => setConflictState(null)}
        onReload={() => {
          setIsReloadingConflict(true);
          void timeQuery.refetch().finally(() => {
            setIsReloadingConflict(false);
            setConflictState(null);
            cancelEditing({ restoreFocus: true });
          });
        }}
      />

      <ConfirmActionDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null);
            setDeleteError(null);
          }
        }}
        onCloseAutoFocus={(event) => {
          const target = afterDeleteFocusRef.current;
          if (!target) {
            return;
          }
          afterDeleteFocusRef.current = null;
          pendingFocusRef.current = null;
          event.preventDefault();
          focusEntryOrHeading(target.fallbackEntryId);
        }}
        title={t('tasks.time.deleteDialogTitle')}
        description={
          pendingDelete
            ? currentUserId && currentUserId === pendingDelete.user.id
              ? t('tasks.time.deleteDialogDescription', {
                  duration: formatDuration(pendingDelete.minutes),
                  date: formatLocalDate(pendingDelete.workedOn, i18n.language),
                })
              : t('tasks.time.deleteOtherDialogDescription', {
                  duration: formatDuration(pendingDelete.minutes),
                  user: pendingDelete.user.name,
                  date: formatLocalDate(pendingDelete.workedOn, i18n.language),
                })
            : ''
        }
        confirmLabel={t('tasks.time.deleteConfirm')}
        isPending={deleteTimeEntry.isPending}
        errorMessage={deleteError}
        onConfirm={() => {
          if (!pendingDelete) {
            return;
          }
          const deletingIndex = visibleEntries.findIndex(
            (item) => item.id === pendingDelete.id,
          );
          const nextEntry =
            visibleEntries[deletingIndex + 1] ?? visibleEntries[deletingIndex - 1];
          const fallbackEntryId = nextEntry?.id ?? null;

          setDeleteError(null);
          deleteTimeEntry.mutate(pendingDelete.id, {
            onSuccess: () => {
              afterDeleteFocusRef.current = { fallbackEntryId };
              pendingFocusRef.current = { type: 'after-delete', fallbackEntryId };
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
