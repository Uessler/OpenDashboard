import { useState } from 'react';
import { Kanban, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink, useNavigate } from 'react-router';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { useCreateBoard, useTeamBoards } from '../api/boardsApi';
import { BoardDialog } from './BoardDialog';

interface SidebarBoardsSectionProps {
  teamId: string;
  onNavigate?: () => void;
}

export function SidebarBoardsSection({ teamId, onNavigate }: SidebarBoardsSectionProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: boards, isPending, isError, refetch, isFetching } = useTeamBoards(teamId);
  const createBoard = useCreateBoard(teamId);
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between px-2.5">
        <div className="text-muted-foreground flex items-center gap-2 text-xs font-medium tracking-wide uppercase">
          <Kanban className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('nav.boards')}</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground h-6 w-6"
          aria-label={t('sidebar.createBoard')}
          onClick={() => {
            createBoard.reset();
            setCreateOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>

      {isPending ? (
        <div className="space-y-1.5 px-2.5">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-3/4" />
        </div>
      ) : isError ? (
        <div role="alert" className="space-y-2 px-2.5">
          <p className="text-muted-foreground text-xs leading-relaxed">
            {t('sidebar.boardsError')}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : !boards || boards.length === 0 ? (
        <p className="text-muted-foreground px-2.5 text-xs leading-relaxed">
          {t('sidebar.noBoards')}
        </p>
      ) : (
        <ul className="space-y-0.5">
          {boards.map((board) => (
            <li key={board.id}>
              <NavLink
                to={`/teams/${teamId}/boards/${board.id}`}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'focus-visible:ring-ring flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none',
                    isActive
                      ? 'bg-accent text-accent-foreground font-medium'
                      : 'text-sidebar-foreground hover:bg-muted',
                  )
                }
              >
                <span className="truncate">{board.name}</span>
                <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">
                  {board.taskCount}
                </span>
              </NavLink>
            </li>
          ))}
        </ul>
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
                onNavigate?.();
                void navigate(`/teams/${teamId}/boards/${created.id}`);
              },
            },
          );
        }}
      />
    </section>
  );
}
