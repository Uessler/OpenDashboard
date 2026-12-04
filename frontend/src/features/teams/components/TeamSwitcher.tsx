import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Skeleton } from '@/shared/ui/skeleton';
import { useTeams } from '../api/teamsApi';
import { setLastTeamId } from '../lib/lastTeamStorage';

interface TeamSwitcherProps {
  activeTeamId?: string;
  onNavigate?: () => void;
}

export function TeamSwitcher({ activeTeamId, onNavigate }: TeamSwitcherProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: teams, isPending, isError, refetch, isFetching } = useTeams();

  if (isPending) {
    return <Skeleton className="h-10 w-full rounded-md" />;
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="border-border bg-card space-y-2 rounded-md border p-2.5 text-xs"
      >
        <p className="text-muted-foreground">{t('sidebar.teamsError')}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 w-full text-xs"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          {t('common.retry')}
        </Button>
      </div>
    );
  }

  const teamList = teams ?? [];
  const activeTeam = teamList.find((team) => team.id === activeTeamId);

  function handleSelectTeam(teamId: string) {
    setLastTeamId(teamId);
    onNavigate?.();
    void navigate(`/teams/${teamId}`);
  }

  function handleCreateTeam() {
    onNavigate?.();
    void navigate('/teams/new');
  }

  if (teamList.length === 0) {
    return (
      <Button
        type="button"
        variant="outline"
        className="w-full justify-start gap-2 text-sm font-medium"
        onClick={handleCreateTeam}
      >
        <Plus className="text-primary h-4 w-4" aria-hidden="true" />
        <span>{t('sidebar.createTeam')}</span>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-10 w-full justify-between gap-2 px-2.5 font-normal"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              className="bg-accent text-accent-foreground flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold"
              aria-hidden="true"
            >
              {(activeTeam?.name ?? teamList[0]?.name ?? '?').charAt(0).toUpperCase()}
            </span>
            <span className="text-foreground truncate text-sm font-medium">
              {activeTeam ? activeTeam.name : t('sidebar.selectTeam')}
            </span>
            <span className="sr-only">{t('sidebar.switchTeamSuffix')}</span>
          </span>
          <ChevronsUpDown
            className="text-muted-foreground h-4 w-4 shrink-0"
            aria-hidden="true"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[14rem]">
        <DropdownMenuLabel>{t('nav.teams')}</DropdownMenuLabel>
        {teamList.map((team) => {
          const isCurrent = team.id === activeTeamId;
          return (
            <DropdownMenuItem
              key={team.id}
              onSelect={() => handleSelectTeam(team.id)}
              className="justify-between gap-2"
            >
              <span className="truncate">{team.name}</span>
              {isCurrent && (
                <Check className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
              )}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={handleCreateTeam}>
          <Plus className="text-primary h-4 w-4" aria-hidden="true" />
          <span>{t('sidebar.createTeam')}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
