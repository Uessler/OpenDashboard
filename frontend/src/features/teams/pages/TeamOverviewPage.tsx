import { type FormEvent, useId, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Pencil, Plus, Users, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useCurrentUser } from '@/features/auth/api/authApi';
import {
  useBoard,
  useCreateBoard,
  useDeleteBoard,
  useUpdateBoard,
} from '@/features/boards/api/boardsApi';
import { BoardDialog } from '@/features/boards/components/BoardDialog';
import { CreateTaskDialog } from '@/features/tasks/components/CreateTaskDialog';
import {
  ApiError,
  isVersionConflictError,
  translateApiError,
} from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { ConflictDialog } from '@/shared/ui/conflict-dialog';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Skeleton } from '@/shared/ui/skeleton';
import {
  type HomeBoard,
  useTeam,
  useTeamHome,
  useTeamMembers,
  useUpdateTeam,
} from '../api/teamsApi';
import { ConfirmActionDialog } from '../components/ConfirmActionDialog';
import { HomeActivitySection } from '../components/HomeActivitySection';
import { HomeBoardsSection } from '../components/HomeBoardsSection';
import { HomeMyTasksSection } from '../components/HomeMyTasksSection';
import { HomeTeamNumbersCard } from '../components/HomeTeamNumbersCard';
import { RoleBadge } from '../components/RoleBadge';
import { getFirstName } from '../lib/teamHome';

const MAX_TEAM_NAME_LENGTH = 100;
const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';

function subscribeDesktopViewport(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
  mql.addEventListener('change', onStoreChange);
  return () => mql.removeEventListener('change', onStoreChange);
}

function getDesktopViewportSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

function RenameTeamDialog({
  open,
  onOpenChange,
  teamId,
  currentName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teamId: string;
  currentName: string;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const updateTeam = useUpdateTeam(teamId);
  const [name, setName] = useState(currentName);
  const [clientError, setClientError] = useState<string | null>(null);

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
    updateTeam.mutate(
      { name: trimmed },
      {
        onSuccess: () => {
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setClientError(null);
          updateTeam.reset();
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        className="sm:max-w-md"
        closeLabel={t('common.close')}
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>{t('teams.overview.renameTitle')}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {apiError && !apiError.fieldErrors.name && (
            <div
              role="alert"
              className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
            >
              {apiError.message}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor={inputId}>{t('teams.create.nameLabel')}</Label>
            <Input
              id={inputId}
              name="name"
              type="text"
              maxLength={MAX_TEAM_NAME_LENGTH}
              placeholder={t('teams.overview.renamePlaceholder')}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (clientError) {
                  setClientError(null);
                }
              }}
              aria-invalid={Boolean(fieldError)}
              disabled={updateTeam.isPending}
              autoFocus
            />
            {fieldError && <p className="text-destructive text-xs">{fieldError}</p>}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={updateTeam.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={updateTeam.isPending || name.trim() === currentName}
            >
              {updateTeam.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RenameBoardModal({
  teamId,
  board,
  onClose,
}: {
  teamId: string;
  board: HomeBoard | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const {
    data: fullBoard,
    isPending: isLoadingBoard,
    refetch: refetchBoard,
  } = useBoard(board?.boardId);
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
        open={Boolean(board)}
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
        isLoadingInitial={Boolean(board) && (isLoadingBoard || !fullBoard)}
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
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { teamId } = useParams<{ teamId: string }>();

  const isDesktop = useSyncExternalStore(
    subscribeDesktopViewport,
    getDesktopViewportSnapshot,
    () => false,
  );

  const rawNoticeKey = (location.state as { noticeKey?: unknown } | null)?.noticeKey;
  const activeNotice =
    rawNoticeKey === 'boardDeleted'
      ? t('boards.realtime.boardDeletedNotice')
      : rawNoticeKey === 'boardUnavailable'
        ? t('boards.realtime.boardUnavailableNotice')
        : null;

  const { data: currentUser } = useCurrentUser();
  const { data: team, isPending, isError, error, refetch, isFetching } = useTeam(teamId);
  const homeQuery = useTeamHome(team?.id);
  const { data: members } = useTeamMembers(team?.id);

  const resolvedTeamId = team?.id ?? teamId ?? '';
  const createBoard = useCreateBoard(resolvedTeamId);
  const deleteBoard = useDeleteBoard(resolvedTeamId);

  const [createBoardOpen, setCreateBoardOpen] = useState(false);
  const [renameTeamOpen, setRenameTeamOpen] = useState(false);
  const [boardToRename, setBoardToRename] = useState<HomeBoard | null>(null);
  const [boardToDelete, setBoardToDelete] = useState<HomeBoard | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [createTaskBoardId, setCreateTaskBoardId] = useState<string | null>(null);

  const homeBoards = Array.isArray(homeQuery.data?.boards) ? homeQuery.data.boards : [];
  const homeMyTasks = Array.isArray(homeQuery.data?.myTasks?.tasks)
    ? homeQuery.data.myTasks.tasks
    : [];
  const homeUnassignedTasks = Array.isArray(homeQuery.data?.unassignedTasks?.tasks)
    ? homeQuery.data.unassignedTasks.tasks
    : [];
  const homeActivity = Array.isArray(homeQuery.data?.activity)
    ? homeQuery.data.activity
    : [];
  const boardIdToLoad =
    createTaskBoardId ?? (homeBoards.length === 1 ? homeBoards[0]?.boardId : undefined);
  const { data: createTaskBoard } = useBoard(boardIdToLoad);

  if (isPending) {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-9 w-52" />
          <Skeleton className="h-5 w-44" />
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <Skeleton className="h-64 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
          <div className="space-y-6">
            <Skeleton className="h-32 rounded-xl" />
            <Skeleton className="h-72 rounded-xl" />
          </div>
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
  const firstName = getFirstName(currentUser?.name);
  const greetingText = firstName
    ? t('teams.home.greeting', { name: firstName })
    : team.name;

  function openCreateBoardDialog() {
    createBoard.reset();
    setCreateBoardOpen(true);
  }

  const primaryAction =
    homeBoards.length === 0 ? (
      <Button type="button" onClick={openCreateBoardDialog}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        <span>{t('boards.list.createButton')}</span>
      </Button>
    ) : homeBoards.length === 1 ? (
      <Button type="button" onClick={() => setCreateTaskBoardId(homeBoards[0]!.boardId)}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        <span>{t('boards.workspace.newTask')}</span>
      </Button>
    ) : (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t('boards.workspace.newTask')}</span>
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
            {t('teams.home.chooseBoardForTask')}
          </DropdownMenuLabel>
          {homeBoards.map((board) => (
            <DropdownMenuItem
              key={board.boardId}
              onSelect={() => setCreateTaskBoardId(board.boardId)}
            >
              <span className="truncate">{board.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );

  const myTasksSection = homeQuery.data ? (
    <HomeMyTasksSection
      key={team.id}
      teamId={team.id}
      tasks={homeMyTasks}
      unassignedTasks={homeUnassignedTasks}
      unassignedCount={homeQuery.data.unassignedTasks?.count}
      currentUserId={currentUser?.id}
    />
  ) : null;

  const teamNumbersSection = <HomeTeamNumbersCard teamId={team.id} />;

  const boardsSection = homeQuery.data ? (
    <HomeBoardsSection
      teamId={team.id}
      boards={homeBoards}
      canManageTeam={canManageTeam}
      onCreateBoard={openCreateBoardDialog}
      onRenameBoard={(board) => setBoardToRename(board)}
      onDeleteBoard={(board) => {
        setDeleteError(null);
        setBoardToDelete(board);
      }}
    />
  ) : null;

  const activitySection = homeQuery.data ? (
    <HomeActivitySection
      teamId={team.id}
      activity={homeActivity}
      currentUserId={currentUser?.id}
    />
  ) : null;

  return (
    <div className="min-w-0 space-y-6">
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

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            {greetingText}
          </h1>

          <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="text-foreground font-medium">{team.name}</span>
            {canManageTeam && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-foreground h-6 w-6"
                aria-label={t('teams.overview.renameTitle')}
                title={t('teams.overview.renameTitle')}
                onClick={() => setRenameTeamOpen(true)}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
            <RoleBadge role={team.myRole} />
            <Link
              to={`/teams/${team.id}/members`}
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1 rounded-sm text-xs hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('teams.overview.memberCount', { count: team.memberCount })}</span>
            </Link>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!homeQuery.isPending && !homeQuery.isError && primaryAction}
        </div>
      </header>

      {homeQuery.isPending ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <Skeleton className="h-64 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
          <div className="space-y-6">
            {teamNumbersSection}
            <Skeleton className="h-72 rounded-xl" />
          </div>
        </div>
      ) : homeQuery.isError ? (
        <div className="space-y-6">
          <Card>
            <CardContent
              className="flex flex-col items-center gap-3 p-8 text-center"
              role="alert"
            >
              <p className="text-muted-foreground text-sm">
                {translateApiError(homeQuery.error, t).message}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void homeQuery.refetch()}
                disabled={homeQuery.isFetching}
              >
                {t('common.retry')}
              </Button>
            </CardContent>
          </Card>
          {teamNumbersSection}
        </div>
      ) : isDesktop ? (
        <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start gap-6">
          <div className="min-w-0 space-y-6">
            {myTasksSection}
            {boardsSection}
          </div>
          <div className="min-w-0 space-y-6">
            {teamNumbersSection}
            {activitySection}
          </div>
        </div>
      ) : (
        <div className="min-w-0 space-y-6">
          {myTasksSection}
          {teamNumbersSection}
          {boardsSection}
          {activitySection}
        </div>
      )}

      {canManageTeam && (
        <RenameTeamDialog
          key={`${team.id}:${renameTeamOpen ? 'open' : 'closed'}`}
          open={renameTeamOpen}
          onOpenChange={setRenameTeamOpen}
          teamId={team.id}
          currentName={team.name}
        />
      )}

      <BoardDialog
        open={createBoardOpen}
        onOpenChange={(open) => {
          setCreateBoardOpen(open);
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
                setCreateBoardOpen(false);
                void navigate(`/teams/${team.id}/boards/${created.id}`);
              },
            },
          );
        }}
      />

      <RenameBoardModal
        teamId={team.id}
        board={boardToRename}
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
          deleteBoard.mutate(boardToDelete.boardId, {
            onSuccess: () => {
              setBoardToDelete(null);
            },
            onError: (err) => {
              setDeleteError(translateApiError(err, t).message);
            },
          });
        }}
      />

      {createTaskBoard && createTaskBoard.id === createTaskBoardId && (
        <CreateTaskDialog
          open={Boolean(createTaskBoardId)}
          onOpenChange={(open) => {
            if (!open) {
              setCreateTaskBoardId(null);
            }
          }}
          boardId={createTaskBoard.id}
          teamId={team.id}
          statuses={createTaskBoard.statuses}
          labels={createTaskBoard.labels}
          members={members ?? []}
        />
      )}
    </div>
  );
}

export default TeamOverviewPage;
