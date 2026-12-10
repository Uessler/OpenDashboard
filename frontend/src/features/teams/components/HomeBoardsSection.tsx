import { Kanban, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { formatRelativeTime } from '@/shared/lib/formatRelativeTime';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import type { HomeBoard } from '../api/teamsApi';

interface HomeBoardsSectionProps {
  teamId: string;
  boards: HomeBoard[];
  canManageTeam: boolean;
  onCreateBoard: () => void;
  onRenameBoard: (board: HomeBoard) => void;
  onDeleteBoard: (board: HomeBoard) => void;
}

export function HomeBoardsSection({
  teamId,
  boards,
  canManageTeam,
  onCreateBoard,
  onRenameBoard,
  onDeleteBoard,
}: HomeBoardsSectionProps) {
  const { t, i18n } = useTranslation();

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{t('boards.list.title')}</CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2.5 text-xs"
            onClick={onCreateBoard}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('boards.list.createButton')}</span>
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        {boards.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <div className="bg-accent text-accent-foreground flex h-10 w-10 items-center justify-center rounded-xl">
              <Kanban className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="max-w-sm space-y-1">
              <h3 className="text-foreground text-sm font-semibold">
                {t('boards.list.emptyTitle')}
              </h3>
              <p className="text-muted-foreground text-xs">
                {t('boards.list.emptyDescription')}
              </p>
            </div>
            <Button type="button" size="sm" onClick={onCreateBoard}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t('boards.list.createButton')}</span>
            </Button>
          </div>
        ) : (
          <ul className="divide-border/60 divide-y">
            {boards.map((board) => {
              const total = board.finished + board.inProgress + board.notStarted;
              const legendText =
                total > 0
                  ? t('teams.home.boards.legend', {
                      finished: t('teams.home.boards.finishedCount', {
                        count: board.finished,
                      }),
                      inProgress: t('teams.home.boards.inProgressCount', {
                        count: board.inProgress,
                      }),
                      notStarted: t('teams.home.boards.notStartedCount', {
                        count: board.notStarted,
                      }),
                    })
                  : null;

              return (
                <li
                  key={board.boardId}
                  className="flex min-w-0 items-start justify-between gap-2 py-3.5 first:pt-1 last:pb-1"
                >
                  <Link
                    to={`/teams/${teamId}/boards/${board.boardId}`}
                    className="group focus-visible:ring-ring min-w-0 flex-1 space-y-2 rounded-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                  >
                    <div className="flex min-w-0 items-baseline justify-between gap-2">
                      <h3 className="text-foreground group-hover:text-primary truncate text-sm font-semibold">
                        {board.name}
                      </h3>
                      <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                        {t('teams.home.boards.lastActivity', {
                          time: formatRelativeTime(board.lastActivityAt, i18n.language),
                        })}
                      </span>
                    </div>

                    {total === 0 ? (
                      <p className="text-muted-foreground text-xs">
                        {t('teams.home.boards.noTasks')}
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        <div
                          aria-hidden="true"
                          className="bg-muted flex h-2 w-full gap-[2px] overflow-hidden rounded-full"
                        >
                          {board.finished > 0 && (
                            <div
                              className="h-full bg-emerald-500"
                              style={{ flexGrow: board.finished }}
                            />
                          )}
                          {board.inProgress > 0 && (
                            <div
                              className="bg-primary h-full"
                              style={{ flexGrow: board.inProgress }}
                            />
                          )}
                          {board.notStarted > 0 && (
                            <div
                              className="h-full bg-zinc-400"
                              style={{ flexGrow: board.notStarted }}
                            />
                          )}
                        </div>
                        <p className="text-muted-foreground text-xs tabular-nums">
                          {legendText}
                        </p>
                      </div>
                    )}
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
                      <DropdownMenuItem onSelect={() => onRenameBoard(board)}>
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        <span>{t('boards.list.renameAction')}</span>
                      </DropdownMenuItem>
                      {canManageTeam && (
                        <DropdownMenuItem
                          className="text-destructive focus:bg-destructive/5 focus:text-destructive"
                          onSelect={() => onDeleteBoard(board)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          <span>{t('boards.list.deleteAction')}</span>
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
