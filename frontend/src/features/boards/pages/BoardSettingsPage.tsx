import { type FormEvent, useId, useMemo, useState } from 'react';
import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  GripVertical,
  Plus,
  Square,
  SquareCheck,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { useTeam } from '@/features/teams/api/teamsApi';
import { ConfirmActionDialog } from '@/features/teams/components/ConfirmActionDialog';
import {
  ApiError,
  isVersionConflictError,
  translateApiError,
} from '@/shared/api/problemDetail';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/shared/ui/card';
import { ConflictDialog } from '@/shared/ui/conflict-dialog';
import { Input } from '@/shared/ui/input';
import { Label as FormLabel } from '@/shared/ui/label';
import { Skeleton } from '@/shared/ui/skeleton';
import { Textarea } from '@/shared/ui/textarea';
import {
  type Board,
  type Label,
  type LabelColor,
  type Status,
  useBoard,
  useCreateLabel,
  useCreateStatus,
  useDeleteBoard,
  useDeleteLabel,
  useDeleteStatus,
  useReorderStatuses,
  useUpdateBoard,
  useUpdateLabel,
  useUpdateStatus,
} from '../api/boardsApi';
import { LabelPill } from '../components/LabelPill';
import { getLabelColorStyle, LABEL_COLOR_KEYS } from '../lib/labelColors';

function ColorPalettePicker({
  value,
  onChange,
  disabled,
}: {
  value: LabelColor;
  onChange: (color: LabelColor) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      role="radiogroup"
      aria-label={t('boards.settings.labels.colorLabel')}
    >
      {LABEL_COLOR_KEYS.map((colorKey) => {
        const style = getLabelColorStyle(colorKey);
        const selected = value === colorKey;
        return (
          <button
            key={colorKey}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={t(`boards.settings.labels.colors.${colorKey}`)}
            disabled={disabled}
            onClick={() => onChange(colorKey)}
            className={cn(
              'focus-visible:ring-ring flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition-all focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:outline-none',
              selected
                ? 'border-foreground scale-105'
                : 'hover:border-border border-transparent',
            )}
          >
            <span className={cn('h-4 w-4 rounded-full', style.dot)} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

function SortableStatusRow({
  status,
  canMoveUp,
  canMoveDown,
  isSaving,
  onMoveUp,
  onMoveDown,
  onSaveName,
  onToggleDone,
  onToggleCountsAsDelivery,
  onDelete,
}: {
  status: Status;
  canMoveUp: boolean;
  canMoveDown: boolean;
  isSaving: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onSaveName: (name: string) => void;
  onToggleDone: () => void;
  onToggleCountsAsDelivery: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(status.name);

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: status.id });

  const isDone = status.category === 'DONE';
  const countsAsDelivery = status.countsAsDelivery;
  const isDirty = name.trim() !== status.name;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!isSaving && isDirty && trimmed) {
      onSaveName(trimmed);
    }
  }

  return (
    <form
      ref={setNodeRef}
      onSubmit={handleSubmit}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={cn(
        'border-border bg-card flex flex-col gap-2.5 rounded-lg border p-3 sm:flex-row sm:items-center',
        isDragging && 'border-primary/50 bg-accent/30 z-10',
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring cursor-grab rounded p-1 transition-colors focus-visible:ring-2 focus-visible:outline-none active:cursor-grabbing"
          aria-label={t('boards.settings.statuses.dragHandle', { name: status.name })}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>

        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={60}
          aria-label={t('boards.settings.statuses.renameLabel', { name: status.name })}
          className="h-9 min-w-0 flex-1"
          disabled={isSaving}
        />
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={isDone}
          aria-label={t('boards.settings.statuses.doneToggleAriaLabel', {
            name: status.name,
          })}
          disabled={isSaving}
          onClick={onToggleDone}
          className={cn(
            'gap-1.5 px-2 text-xs',
            isDone
              ? 'text-emerald-700 hover:text-emerald-800 dark:text-emerald-300 dark:hover:text-emerald-200'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {isDone ? (
            <SquareCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{t('boards.settings.statuses.doneToggle')}</span>
        </Button>

        {isDone && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={countsAsDelivery}
            aria-label={t('boards.settings.statuses.countsAsDeliveryAriaLabel', {
              name: status.name,
            })}
            disabled={isSaving}
            onClick={onToggleCountsAsDelivery}
            className={cn(
              'gap-1.5 px-2 text-xs',
              countsAsDelivery
                ? 'text-emerald-700 hover:text-emerald-800 dark:text-emerald-300 dark:hover:text-emerald-200'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {countsAsDelivery ? (
              <SquareCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{t('boards.settings.statuses.countsAsDeliveryToggle')}</span>
          </Button>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground h-8 w-8"
          aria-label={t('boards.settings.statuses.moveUp', { name: status.name })}
          disabled={isSaving || !canMoveUp}
          onClick={onMoveUp}
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground h-8 w-8"
          aria-label={t('boards.settings.statuses.moveDown', { name: status.name })}
          disabled={isSaving || !canMoveDown}
          onClick={onMoveDown}
        >
          <ArrowDown className="h-4 w-4" aria-hidden="true" />
        </Button>

        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={isSaving || !isDirty || !name.trim()}
        >
          {t('boards.settings.statuses.saveRename')}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-destructive h-8 w-8"
          aria-label={t('boards.settings.statuses.deleteAriaLabel', {
            name: status.name,
          })}
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}

function LabelRow({
  label,
  isSaving,
  onSave,
  onDelete,
}: {
  label: Label;
  isSaving: boolean;
  onSave: (name: string, color: LabelColor) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState<LabelColor>(label.color);

  if (!editing) {
    return (
      <div className="border-border bg-card flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5">
        <LabelPill name={label.name} color={label.color} />
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setName(label.name);
              setColor(label.color);
              setEditing(true);
            }}
          >
            {t('common.edit')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-destructive h-8 w-8"
            aria-label={t('boards.settings.labels.deleteAriaLabel', { name: label.name })}
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    );
  }

  function handleLabelSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!isSaving && trimmed) {
      onSave(trimmed, color);
      setEditing(false);
    }
  }

  return (
    <form
      onSubmit={handleLabelSubmit}
      className="border-primary/40 bg-card space-y-3 rounded-lg border p-3.5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={50}
          aria-label={t('boards.settings.labels.nameLabel')}
          className="h-9 flex-1"
          disabled={isSaving}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setEditing(false)}
            disabled={isSaving}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={isSaving || !name.trim()}>
            {t('common.save')}
          </Button>
        </div>
      </div>
      <ColorPalettePicker value={color} onChange={setColor} disabled={isSaving} />
    </form>
  );
}

function GeneralSettingsCard({
  board,
  teamId,
  isReloading,
  onReloadBoard,
}: {
  board: Board;
  teamId: string;
  isReloading: boolean;
  onReloadBoard: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const nameId = useId();
  const descId = useId();
  const updateBoard = useUpdateBoard(teamId);

  const [name, setName] = useState(board.name);
  const [description, setDescription] = useState(board.description ?? '');
  const [saved, setSaved] = useState(false);
  const [conflict, setConflict] = useState<{
    attemptedValue: string;
    message: string;
  } | null>(null);

  const isDirty =
    name.trim() !== board.name || (description.trim() || null) !== board.description;
  const apiError =
    updateBoard.error && !isVersionConflictError(updateBoard.error)
      ? translateApiError(updateBoard.error, t)
      : null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      return;
    }
    const trimmedDescription = description.trim();
    const attemptedValue = trimmedDescription
      ? `${trimmed}\n${trimmedDescription}`
      : trimmed;
    setSaved(false);
    setConflict(null);
    updateBoard.mutate(
      {
        boardId: board.id,
        body: {
          name: trimmed,
          description: trimmedDescription || null,
          version: board.version,
        },
      },
      {
        onSuccess: () => setSaved(true),
        onError: (err) => {
          if (isVersionConflictError(err)) {
            setConflict({
              attemptedValue,
              message: translateApiError(err, t).message,
            });
          }
        },
      },
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="pb-4">
          <CardTitle>{t('boards.settings.general.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {apiError && (
            <div
              role="alert"
              className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
            >
              {apiError.message}
            </div>
          )}
          {saved && !apiError && (
            <div
              role="status"
              className="border-primary/20 bg-accent/60 text-accent-foreground rounded-lg border px-3.5 py-2.5 text-sm"
            >
              {t('boards.settings.general.saved')}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <FormLabel htmlFor={nameId}>
                {t('boards.settings.general.nameLabel')}
              </FormLabel>
              <Input
                id={nameId}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setSaved(false);
                }}
                maxLength={120}
                disabled={updateBoard.isPending}
              />
            </div>

            <div className="space-y-1.5">
              <FormLabel htmlFor={descId}>
                {t('boards.settings.general.descriptionLabel')}
              </FormLabel>
              <Textarea
                id={descId}
                rows={3}
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setSaved(false);
                }}
                maxLength={2000}
                disabled={updateBoard.isPending}
              />
            </div>

            <Button
              type="submit"
              disabled={updateBoard.isPending || !isDirty || !name.trim()}
            >
              {updateBoard.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <ConflictDialog
        open={Boolean(conflict)}
        attemptedValue={conflict?.attemptedValue ?? ''}
        description={conflict?.message}
        isReloading={isReloading}
        onCancel={() => {
          setConflict(null);
          updateBoard.reset();
        }}
        onReload={() => {
          void (async () => {
            updateBoard.reset();
            await onReloadBoard();
            setConflict(null);
          })();
        }}
      />
    </>
  );
}

export function BoardSettingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { teamId, boardId } = useParams<{ teamId: string; boardId: string }>();

  const { data: team } = useTeam(teamId);
  const {
    data: board,
    isPending,
    isError,
    error,
    refetch,
    isFetching,
  } = useBoard(boardId);

  const resolvedBoardId = board?.id ?? boardId ?? '';
  const resolvedTeamId = teamId ?? board?.teamId ?? '';

  const createStatus = useCreateStatus(resolvedBoardId, resolvedTeamId);
  const updateStatus = useUpdateStatus(resolvedBoardId, resolvedTeamId);
  const reorderStatuses = useReorderStatuses(resolvedBoardId, resolvedTeamId);
  const deleteStatus = useDeleteStatus(resolvedBoardId, resolvedTeamId);

  const createLabel = useCreateLabel(resolvedBoardId);
  const updateLabel = useUpdateLabel(resolvedBoardId);
  const deleteLabel = useDeleteLabel(resolvedBoardId);
  const deleteBoard = useDeleteBoard(resolvedTeamId);

  const newStatusId = useId();
  const newLabelId = useId();

  const [newStatusName, setNewStatusName] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusConflict, setStatusConflict] = useState<{
    attemptedValue: string;
    message: string;
  } | null>(null);
  const [boardResetToken, setBoardResetToken] = useState(0);
  const [statusResetToken, setStatusResetToken] = useState(0);
  const [isReloadingBoardConflict, setIsReloadingBoardConflict] = useState(false);
  const [isReloadingStatusConflict, setIsReloadingStatusConflict] = useState(false);
  const [statusToDelete, setStatusToDelete] = useState<Status | null>(null);
  const [deleteStatusError, setDeleteStatusError] = useState<string | null>(null);

  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState<LabelColor>('indigo');
  const [labelError, setLabelError] = useState<string | null>(null);
  const [labelToDelete, setLabelToDelete] = useState<Label | null>(null);
  const [deleteLabelError, setDeleteLabelError] = useState<string | null>(null);

  const [deleteBoardOpen, setDeleteBoardOpen] = useState(false);
  const [deleteBoardError, setDeleteBoardError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const statusAnnouncements: Announcements = useMemo(
    () => ({
      onDragStart({ active }) {
        const current = board?.statuses.find((s) => s.id === String(active.id));
        return current
          ? t('boards.settings.statuses.dnd.pickedUp', { name: current.name })
          : '';
      },
      onDragOver({ active, over }) {
        if (!over) return '';
        const current = board?.statuses.find((s) => s.id === String(active.id));
        const target = board?.statuses.find((s) => s.id === String(over.id));
        if (!current || !target) return '';
        return t('boards.settings.statuses.dnd.movedOver', {
          name: current.name,
          overName: target.name,
        });
      },
      onDragEnd({ active, over }) {
        const current = board?.statuses.find((s) => s.id === String(active.id));
        if (!current) return '';
        return over
          ? t('boards.settings.statuses.dnd.dropped', { name: current.name })
          : t('boards.settings.statuses.dnd.cancelled', { name: current.name });
      },
      onDragCancel({ active }) {
        const current = board?.statuses.find((s) => s.id === String(active.id));
        return current
          ? t('boards.settings.statuses.dnd.cancelled', { name: current.name })
          : '';
      },
    }),
    [board?.statuses, t],
  );

  if (isPending) {
    return (
      <div className="space-y-8">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-56 rounded-xl" />
        <Skeleton className="h-56 rounded-xl" />
      </div>
    );
  }

  if (isError || !board || (teamId && board.teamId !== teamId)) {
    if (
      (error instanceof ApiError && error.status === 404) ||
      (board && teamId && board.teamId !== teamId)
    ) {
      return (
        <Card className="mx-auto max-w-md">
          <CardContent className="space-y-4 p-6 text-center">
            <div className="space-y-1.5">
              <h1 className="text-foreground text-base font-semibold">
                {t('boards.workspace.notFoundTitle')}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {t('boards.workspace.notFoundDescription')}
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to={resolvedTeamId ? `/teams/${resolvedTeamId}` : '/'}>
                {t('boards.workspace.backToTeam')}
              </Link>
            </Button>
          </CardContent>
        </Card>
      );
    }

    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 p-6 text-center" role="alert">
          <p className="text-muted-foreground text-sm">
            {translateApiError(error, t).message}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            {t('common.retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  const canDeleteBoard = team?.myRole === 'OWNER' || team?.myRole === 'ADMIN';

  function handleStatusDragEnd(event: DragEndEvent) {
    if (!board) {
      return;
    }
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }

    const oldIndex = board.statuses.findIndex((s) => s.id === active.id);
    const newIndex = board.statuses.findIndex((s) => s.id === over.id);
    if (oldIndex === -1 || newIndex === -1) {
      return;
    }

    const nextOrder = arrayMove(board.statuses, oldIndex, newIndex).map((s) => s.id);
    setStatusError(null);
    reorderStatuses.mutate(nextOrder, {
      onError: (err) => setStatusError(translateApiError(err, t).message),
    });
  }

  function handleAddStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newStatusName.trim();
    if (!trimmed) {
      return;
    }
    setStatusError(null);
    createStatus.mutate(
      { name: trimmed, category: 'IN_PROGRESS', countsAsDelivery: true },
      {
        onSuccess: () => {
          setNewStatusName('');
        },
        onError: (err) => setStatusError(translateApiError(err, t).message),
      },
    );
  }

  function handleAddLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newLabelName.trim();
    if (!trimmed) {
      return;
    }
    setLabelError(null);
    createLabel.mutate(
      { name: trimmed, color: newLabelColor },
      {
        onSuccess: () => {
          setNewLabelName('');
        },
        onError: (err) => setLabelError(translateApiError(err, t).message),
      },
    );
  }

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="text-muted-foreground -ml-2.5"
        >
          <Link to={`/teams/${resolvedTeamId}/boards/${board.id}`}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t('boards.settings.backToBoard')}</span>
          </Link>
        </Button>
        <div>
          <h1 className="text-foreground text-3xl font-semibold tracking-tight">
            {t('boards.settings.title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">{board.name}</p>
        </div>
      </div>

      <GeneralSettingsCard
        key={`${board.id}:${boardResetToken}`}
        board={board}
        teamId={resolvedTeamId}
        isReloading={isReloadingBoardConflict}
        onReloadBoard={async () => {
          setIsReloadingBoardConflict(true);
          try {
            await refetch();
            setBoardResetToken((prev) => prev + 1);
          } finally {
            setIsReloadingBoardConflict(false);
          }
        }}
      />

      {/* Statuses section */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle>{t('boards.settings.statuses.title')}</CardTitle>
          <CardDescription>{t('boards.settings.statuses.description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {statusError && (
            <div
              role="alert"
              className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
            >
              {statusError}
            </div>
          )}

          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            accessibility={{
              screenReaderInstructions: {
                draggable: t('boards.settings.statuses.dnd.instructions'),
              },
              announcements: statusAnnouncements,
            }}
            onDragEnd={handleStatusDragEnd}
          >
            <SortableContext
              items={board.statuses.map((s) => s.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-2">
                {board.statuses.map((status, index) => (
                  <SortableStatusRow
                    key={`${status.id}:${statusResetToken}`}
                    status={status}
                    canMoveUp={index > 0}
                    canMoveDown={index < board.statuses.length - 1}
                    isSaving={updateStatus.isPending || reorderStatuses.isPending}
                    onMoveUp={() => {
                      if (index <= 0) return;
                      const nextOrder = arrayMove(board.statuses, index, index - 1).map(
                        (s) => s.id,
                      );
                      setStatusError(null);
                      reorderStatuses.mutate(nextOrder, {
                        onError: (err) =>
                          setStatusError(translateApiError(err, t).message),
                      });
                    }}
                    onMoveDown={() => {
                      if (index >= board.statuses.length - 1) return;
                      const nextOrder = arrayMove(board.statuses, index, index + 1).map(
                        (s) => s.id,
                      );
                      setStatusError(null);
                      reorderStatuses.mutate(nextOrder, {
                        onError: (err) =>
                          setStatusError(translateApiError(err, t).message),
                      });
                    }}
                    onSaveName={(name) => {
                      setStatusError(null);
                      updateStatus.mutate(
                        {
                          statusId: status.id,
                          body: {
                            name,
                            category: status.category,
                            version: status.version,
                          },
                        },
                        {
                          onError: (err) => {
                            const translated = translateApiError(err, t);
                            if (isVersionConflictError(err)) {
                              setStatusConflict({
                                attemptedValue: name,
                                message: translated.message,
                              });
                            } else {
                              setStatusError(translated.message);
                            }
                          },
                        },
                      );
                    }}
                    onToggleDone={() => {
                      setStatusError(null);
                      const nextCategory =
                        status.category === 'DONE' ? 'IN_PROGRESS' : 'DONE';
                      const attemptedValue =
                        nextCategory === 'DONE'
                          ? t('conflict.statusDone', { name: status.name })
                          : t('conflict.statusNotDone', { name: status.name });
                      updateStatus.mutate(
                        {
                          statusId: status.id,
                          body: {
                            name: status.name,
                            category: nextCategory,
                            version: status.version,
                          },
                        },
                        {
                          onError: (err) => {
                            const translated = translateApiError(err, t);
                            if (isVersionConflictError(err)) {
                              setStatusConflict({
                                attemptedValue,
                                message: translated.message,
                              });
                            } else {
                              setStatusError(translated.message);
                            }
                          },
                        },
                      );
                    }}
                    onToggleCountsAsDelivery={() => {
                      setStatusError(null);
                      const nextCountsAsDelivery = !status.countsAsDelivery;
                      const attemptedValue = nextCountsAsDelivery
                        ? t('conflict.statusCountsAsDelivery', { name: status.name })
                        : t('conflict.statusNotCountsAsDelivery', { name: status.name });
                      updateStatus.mutate(
                        {
                          statusId: status.id,
                          body: {
                            name: status.name,
                            category: status.category,
                            countsAsDelivery: nextCountsAsDelivery,
                            version: status.version,
                          },
                        },
                        {
                          onError: (err) => {
                            const translated = translateApiError(err, t);
                            if (isVersionConflictError(err)) {
                              setStatusConflict({
                                attemptedValue,
                                message: translated.message,
                              });
                            } else {
                              setStatusError(translated.message);
                            }
                          },
                        },
                      );
                    }}
                    onDelete={() => {
                      setDeleteStatusError(null);
                      setStatusToDelete(status);
                    }}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>

          <form
            onSubmit={handleAddStatus}
            className="border-border grid gap-3 border-t pt-4 sm:grid-cols-[1fr_auto] sm:items-end"
          >
            <div className="space-y-1.5">
              <FormLabel htmlFor={newStatusId}>
                {t('boards.settings.statuses.nameLabel')}
              </FormLabel>
              <Input
                id={newStatusId}
                value={newStatusName}
                onChange={(event) => setNewStatusName(event.target.value)}
                maxLength={60}
                placeholder={t('boards.settings.statuses.namePlaceholder')}
                disabled={createStatus.isPending}
              />
            </div>

            <Button
              type="submit"
              variant="secondary"
              disabled={createStatus.isPending || !newStatusName.trim()}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t('boards.settings.statuses.addButton')}</span>
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Labels section */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle>{t('boards.settings.labels.title')}</CardTitle>
          <CardDescription>{t('boards.settings.labels.description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {labelError && (
            <div
              role="alert"
              className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
            >
              {labelError}
            </div>
          )}

          {board.labels.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t('boards.settings.labels.empty')}
            </p>
          ) : (
            <div className="space-y-2">
              {board.labels.map((label) => (
                <LabelRow
                  key={label.id}
                  label={label}
                  isSaving={updateLabel.isPending}
                  onSave={(name, color) => {
                    setLabelError(null);
                    updateLabel.mutate(
                      { labelId: label.id, body: { name, color } },
                      {
                        onError: (err) =>
                          setLabelError(translateApiError(err, t).message),
                      },
                    );
                  }}
                  onDelete={() => {
                    setDeleteLabelError(null);
                    setLabelToDelete(label);
                  }}
                />
              ))}
            </div>
          )}

          <form
            onSubmit={handleAddLabel}
            className="border-border space-y-3 border-t pt-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1.5">
                <FormLabel htmlFor={newLabelId}>
                  {t('boards.settings.labels.nameLabel')}
                </FormLabel>
                <Input
                  id={newLabelId}
                  value={newLabelName}
                  onChange={(event) => setNewLabelName(event.target.value)}
                  maxLength={50}
                  placeholder={t('boards.settings.labels.namePlaceholder')}
                  disabled={createLabel.isPending}
                />
              </div>

              <Button
                type="submit"
                variant="secondary"
                disabled={createLabel.isPending || !newLabelName.trim()}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{t('boards.settings.labels.addButton')}</span>
              </Button>
            </div>

            <div className="space-y-1.5">
              <span className="text-muted-foreground text-xs font-medium">
                {t('boards.settings.labels.colorLabel')}
              </span>
              <ColorPalettePicker
                value={newLabelColor}
                onChange={setNewLabelColor}
                disabled={createLabel.isPending}
              />
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Danger zone — OWNER / ADMIN only */}
      {canDeleteBoard && (
        <Card className="border-destructive/30">
          <CardHeader className="pb-4">
            <CardTitle className="text-destructive">
              {t('boards.settings.general.dangerTitle')}
            </CardTitle>
            <CardDescription>
              {t('boards.settings.general.dangerDescription')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setDeleteBoardError(null);
                setDeleteBoardOpen(true);
              }}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>{t('boards.deleteDialog.confirm')}</span>
            </Button>
          </CardContent>
        </Card>
      )}

      <ConfirmActionDialog
        open={Boolean(statusToDelete)}
        onOpenChange={(open) => {
          if (!open) {
            setStatusToDelete(null);
            setDeleteStatusError(null);
          }
        }}
        title={t('boards.settings.statuses.deleteDialogTitle')}
        description={t('boards.settings.statuses.deleteDialogDescription', {
          name: statusToDelete?.name ?? '',
        })}
        confirmLabel={t('common.delete')}
        isPending={deleteStatus.isPending}
        errorMessage={deleteStatusError}
        onConfirm={() => {
          if (!statusToDelete) {
            return;
          }
          setDeleteStatusError(null);
          deleteStatus.mutate(statusToDelete.id, {
            onSuccess: () => setStatusToDelete(null),
            onError: (err) => setDeleteStatusError(translateApiError(err, t).message),
          });
        }}
      />

      <ConflictDialog
        open={Boolean(statusConflict)}
        attemptedValue={statusConflict?.attemptedValue ?? ''}
        description={statusConflict?.message}
        isReloading={isReloadingStatusConflict}
        onCancel={() => setStatusConflict(null)}
        onReload={() => {
          void (async () => {
            setIsReloadingStatusConflict(true);
            try {
              await refetch();
              setStatusConflict(null);
              setStatusResetToken((prev) => prev + 1);
            } finally {
              setIsReloadingStatusConflict(false);
            }
          })();
        }}
      />

      <ConfirmActionDialog
        open={Boolean(labelToDelete)}
        onOpenChange={(open) => {
          if (!open) {
            setLabelToDelete(null);
            setDeleteLabelError(null);
          }
        }}
        title={t('boards.settings.labels.deleteDialogTitle')}
        description={t('boards.settings.labels.deleteDialogDescription', {
          name: labelToDelete?.name ?? '',
        })}
        confirmLabel={t('common.delete')}
        isPending={deleteLabel.isPending}
        errorMessage={deleteLabelError}
        onConfirm={() => {
          if (!labelToDelete) {
            return;
          }
          setDeleteLabelError(null);
          deleteLabel.mutate(labelToDelete.id, {
            onSuccess: () => setLabelToDelete(null),
            onError: (err) => setDeleteLabelError(translateApiError(err, t).message),
          });
        }}
      />

      <ConfirmActionDialog
        open={deleteBoardOpen}
        onOpenChange={(open) => {
          setDeleteBoardOpen(open);
          if (!open) {
            setDeleteBoardError(null);
          }
        }}
        title={t('boards.deleteDialog.title')}
        description={t('boards.deleteDialog.description', { name: board.name })}
        confirmLabel={t('boards.deleteDialog.confirm')}
        isPending={deleteBoard.isPending}
        errorMessage={deleteBoardError}
        onConfirm={() => {
          setDeleteBoardError(null);
          deleteBoard.mutate(board.id, {
            onSuccess: () => {
              setDeleteBoardOpen(false);
              void navigate(`/teams/${resolvedTeamId}`, { replace: true });
            },
            onError: (err) => setDeleteBoardError(translateApiError(err, t).message),
          });
        }}
      />
    </div>
  );
}

export default BoardSettingsPage;
