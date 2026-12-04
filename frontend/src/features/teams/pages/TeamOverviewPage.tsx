import { type FormEvent, useId, useState } from 'react';
import { Kanban, MoreHorizontal, Pencil, Plus, Trash2, Users, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  type BoardSummary,
  useBoard,
  useCreateBoard,
  useDeleteBoard,
  useTeamBoards,
  useUpdateBoard,
} from '@/features/boards/api/boardsApi';
import { BoardDialog } from '@/features/boards/components/BoardDialog';
import {
  ApiError,
  isVersionConflictError,
  translateApiError,
} from '@/shared/api/problemDetail';
import { formatShortDate } from '@/shared/lib/formatDate';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { ConflictDialog } from '@/shared/ui/conflict-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Skeleton } from '@/shared/ui/skeleton';
import { useTeam, useUpdateTeam } from '../api/teamsApi';
import { ConfirmActionDialog } from '../components/ConfirmActionDialog';
import { RoleBadge } from '../components/RoleBadge';

const MAX_TEAM_NAME_LENGTH = 100;

function RenameTeamCard({
  teamId,
  currentName,
}: {
  teamId: string;
  currentName: string;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const updateTeam = useUpdateTeam(teamId);

  const [name, setName] = useState(currentName);
  const [clientError, setClientError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const apiError = updateTeam.error ? translateApiError(updateTeam.error, t) : null;
  const fieldError = clientError ?? apiError?.fieldErrors.name;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setClientError(t('teams.create.validationNameRequired'));
      return;
    }
    if (trimmed.length > MAX_TEAM_NAME_LENGTH) {
      setClientError(
        t('teams.create.validationNameMaxLength', { max: MAX_TEAM_NAME_LENGTH }),
      );
      return;
    }

    setClientError(null);
    setSavedNotice(false);
    updateTeam.mutate(
      { name: trimmed },
      {
        onSuccess: () => {
          setSavedNotice(true);
        },
      },
    );
  }

  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>{t('teams.overview.renameTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {apiError && !apiError.fieldErrors.name && (
          <div
            role="alert"
            className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
          >
            {apiError.message}
          </div>
        )}

        {savedNotice && !apiError && (
          <div
            role="status"
            className="border-primary/20 bg-accent/60 text-accent-foreground rounded-lg border px-3.5 py-2.5 text-sm"
          >
            {t('teams.overview.renameSuccess')}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          noValidate
        >
          <div className="flex-1 space-y-1.5">
            <Label htmlFor={inputId} className="sr-only">
              {t('teams.overview.renameTitle')}
            </Label>
            <Input
              id={inputId}
              name="name"
              type="text"
              maxLength={MAX_TEAM_NAME_LENGTH}
              placeholder={t('teams.overview.renamePlaceholder')}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setSavedNotice(false);
                if (clientError) {
                  setClientError(null);
                }
              }}
              aria-invalid={Boolean(fieldError)}
              disabled={updateTeam.isPending}
            />
            {fieldError && <p className="text-destructive text-xs">{fieldError}</p>}
          </div>

          <Button
            type="submit"
            variant="outline"
            disabled={updateTeam.isPending || name.trim() === currentName}
          >
            {updateTeam.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function RenameBoardModal({
  teamId,
  boardSummary,
  onClose,
}: {
  teamId: string;
  boardSummary: BoardSummary | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const {
    data: fullBoard,
    isPending: isLoadingBoard,
    refetch: refetchBoard,
  } = useBoard(boardSummary?.id);
  const updateBoard = useUpdateBoard(teamId);
  const [resetToken, setResetToken] = useState(0);
  const [isReloadingConflict, setIsReloadingConflict] = useState(false);
  const [conflict, setConflict] = useState<{
    attemptedValue: string;
    message: string;
  } | null>(null);

  const nonConflictError =
    updateBoard.error && !isVersionConflictError(updateBoard.error)
      ? updateBoard.error
      : null;

  return (
    <>
      <BoardDialog
        open={Boolean(boardSummary)}
        onOpenChange={(open) => {
          if (!open) {
            setConflict(null);
            updateBoard.reset();
            onClose();
          }
        }}
        title={t('boards.renameDialog.title')}
        description={t('boards.renameDialog.description')}
        submitLabel={t('boards.renameDialog.submit')}
        initialName={fullBoard?.name ?? ''}
        initialDescription={fullBoard?.description ?? ''}
        isLoadingInitial={Boolean(boardSummary) && (isLoadingBoard || !fullBoard)}
        formKey={fullBoard ? `${fullBoard.id}:${resetToken}` : undefined}
        isPending={updateBoard.isPending}
        error={nonConflictError}
        onSubmit={({ name, description }) => {
          if (!fullBoard) {
            return;
          }
          const attemptedValue = description ? `${name}\n${description}` : name;
          setConflict(null);
          updateBoard.mutate(
            {
              boardId: fullBoard.id,
              body: {
                name,
                description: description || null,
                version: fullBoard.version,
              },
            },
            {
              onSuccess: () => {
                onClose();
              },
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
        }}
      />

      <ConflictDialog
        open={Boolean(conflict)}
        attemptedValue={conflict?.attemptedValue ?? ''}
        description={conflict?.message}
        isReloading={isReloadingConflict}
        onCancel={() => {
          setConflict(null);
          updateBoard.reset();
        }}
        onReload={() => {
          void (async () => {
            setIsReloadingConflict(true);
            try {
              await refetchBoard();
              setConflict(null);
              updateBoard.reset();
              setResetToken((prev) => prev + 1);
            } finally {
              setIsReloadingConflict(false);
            }
          })();
        }}
      />
    </>
  );
}

export function TeamOverviewPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { teamId } = useParams<{ teamId: string }>();

  const rawNoticeKey = (location.state as { noticeKey?: unknown } | null)?.noticeKey;
  const activeNotice =
    rawNoticeKey === 'boardDeleted'
      ? t('boards.realtime.boardDeletedNotice')
      : rawNoticeKey === 'boardUnavailable'
        ? t('boards.realtime.boardUnavailableNotice')
        : null;

  const { data: team, isPending, isError, error, refetch, isFetching } = useTeam(teamId);
  const {
    data: boards,
    isPending: isBoardsPending,
    isError: isBoardsError,
    error: boardsError,
    refetch: refetchBoards,
  } = useTeamBoards(team?.id);

  const resolvedTeamId = team?.id ?? teamId ?? '';
  const createBoard = useCreateBoard(resolvedTeamId);
  const deleteBoard = useDeleteBoard(resolvedTeamId);

  const [createOpen, setCreateOpen] = useState(false);
  const [boardToRename, setBoardToRename] = useState<BoardSummary | null>(null);
  const [boardToDelete, setBoardToDelete] = useState<BoardSummary | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (isPending) {
    return (
      <div className="space-y-8">
        <div className="space-y-2.5">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-5 w-40" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
        </div>
      </div>
    );
  }

  if (isError || !team) {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <Card className="mx-auto max-w-md">
          <CardContent className="space-y-4 p-6 text-center">
            <div className="space-y-1.5">
              <h1 className="text-foreground text-base font-semibold">
                {t('teams.overview.notFoundTitle')}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {t('teams.overview.notFoundDescription')}
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to="/">{t('teams.overview.backToTeams')}</Link>
            </Button>
          </CardContent>
        </Card>
      );
    }

    const translated = translateApiError(error, t);
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="space-y-4 p-6 text-center" role="alert">
          <p className="text-muted-foreground text-sm">{translated.message}</p>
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

  const canManageTeam = team.myRole === 'OWNER' || team.myRole === 'ADMIN';

  return (
    <div className="space-y-10">
      {activeNotice && (
        <div
          role="status"
          aria-live="polite"
          className="border-primary/25 bg-accent/60 text-accent-foreground flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
        >
          <span>{activeNotice}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            aria-label={t('common.dismiss')}
            onClick={() => {
              void navigate(
                { pathname: location.pathname, search: location.search },
                { replace: true, state: null },
              );
            }}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2.5">
          <h1 className="text-foreground text-3xl font-semibold tracking-tight">
            {team.name}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <RoleBadge role={team.myRole} />
            <Badge variant="outline">
              {t('teams.overview.memberCount', { count: team.memberCount })}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button asChild variant="outline">
            <Link to={`/teams/${team.id}/members`}>
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>
                {canManageTeam
                  ? t('teams.overview.manageMembers')
                  : t('teams.overview.viewMembers')}
              </span>
            </Link>
          </Button>
          <Button
            type="button"
            onClick={() => {
              createBoard.reset();
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t('boards.list.createButton')}</span>
          </Button>
        </div>
      </div>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-foreground text-lg font-semibold tracking-tight">
            {t('boards.list.title')}
          </h2>
        </div>

        {isBoardsPending ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-32 rounded-xl" />
            <Skeleton className="h-32 rounded-xl" />
          </div>
        ) : isBoardsError ? (
          <Card>
            <CardContent
              className="flex flex-col items-center gap-3 p-6 text-center"
              role="alert"
            >
              <p className="text-muted-foreground text-sm">
                {translateApiError(boardsError, t).message}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetchBoards()}
              >
                {t('common.retry')}
              </Button>
            </CardContent>
          </Card>
        ) : !boards || boards.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-4 px-6 py-12 text-center">
              <div className="bg-accent text-accent-foreground flex h-11 w-11 items-center justify-center rounded-xl">
                <Kanban className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="max-w-sm space-y-1.5">
                <h3 className="text-foreground text-base font-semibold">
                  {t('boards.list.emptyTitle')}
                </h3>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  {t('boards.list.emptyDescription')}
                </p>
              </div>
              <Button
                type="button"
                onClick={() => {
                  createBoard.reset();
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{t('boards.list.createButton')}</span>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {boards.map((board) => (
              <Card
                key={board.id}
                className="group hover:border-primary/40 relative transition-colors"
              >
                <div className="flex items-start justify-between gap-2 p-5">
                  <Link
                    to={`/teams/${team.id}/boards/${board.id}`}
                    className="focus-visible:ring-ring min-w-0 flex-1 space-y-3 rounded-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="bg-accent text-accent-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-lg">
                        <Kanban className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <h3 className="text-foreground group-hover:text-primary truncate text-base font-semibold">
                        {board.name}
                      </h3>
                    </div>

                    <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                      <Badge variant="secondary">
                        {t('boards.list.taskCount', { count: board.taskCount })}
                      </Badge>
                      <span>
                        {t('boards.list.updatedAt', {
                          date: formatShortDate(board.updatedAt, i18n.language),
                        })}
                      </span>
                    </div>
                  </Link>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-foreground h-8 w-8 shrink-0"
                        aria-label={t('boards.list.actionsMenuLabel', {
                          name: board.name,
                        })}
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setBoardToRename(board)}>
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        <span>{t('boards.list.renameAction')}</span>
                      </DropdownMenuItem>
                      {canManageTeam && (
                        <DropdownMenuItem
                          className="text-destructive focus:bg-destructive/5 focus:text-destructive"
                          onSelect={() => {
                            setDeleteError(null);
                            setBoardToDelete(board);
                          }}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          <span>{t('boards.list.deleteAction')}</span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {canManageTeam && (
        <RenameTeamCard
          key={`${team.id}:${team.name}`}
          teamId={team.id}
          currentName={team.name}
        />
      )}

      <BoardDialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) {
            createBoard.reset();
          }
        }}
        title={t('boards.createDialog.title')}
        description={t('boards.createDialog.description')}
        submitLabel={t('boards.createDialog.submit')}
        isPending={createBoard.isPending}
        error={createBoard.error}
        onSubmit={({ name, description }) => {
          createBoard.mutate(
            { name, description: description || null },
            {
              onSuccess: (created) => {
                setCreateOpen(false);
                void navigate(`/teams/${team.id}/boards/${created.id}`);
              },
            },
          );
        }}
      />

      <RenameBoardModal
        teamId={team.id}
        boardSummary={boardToRename}
        onClose={() => setBoardToRename(null)}
      />

      <ConfirmActionDialog
        open={Boolean(boardToDelete)}
        onOpenChange={(open) => {
          if (!open) {
            setBoardToDelete(null);
            setDeleteError(null);
          }
        }}
        title={t('boards.deleteDialog.title')}
        description={t('boards.deleteDialog.description', {
          name: boardToDelete?.name ?? '',
        })}
        confirmLabel={t('boards.deleteDialog.confirm')}
        isPending={deleteBoard.isPending}
        errorMessage={deleteError}
        onConfirm={() => {
          if (!boardToDelete) {
            return;
          }
          setDeleteError(null);
          deleteBoard.mutate(boardToDelete.id, {
            onSuccess: () => {
              setBoardToDelete(null);
            },
            onError: (err) => {
              setDeleteError(translateApiError(err, t).message);
            },
          });
        }}
      />
    </div>
  );
}

export default TeamOverviewPage;
