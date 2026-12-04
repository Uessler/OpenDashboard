import { type FormEvent, useId, useState } from 'react';
import { ArrowRight, Kanban, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Skeleton } from '@/shared/ui/skeleton';
import { useTeam, useUpdateTeam } from '../api/teamsApi';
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

export function TeamOverviewPage() {
  const { t } = useTranslation();
  const { teamId } = useParams<{ teamId: string }>();
  const { data: team, isPending, isError, error, refetch, isFetching } = useTeam(teamId);

  if (isPending) {
    return (
      <div className="space-y-8">
        <div className="space-y-2.5">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-5 w-40" />
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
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
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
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
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-4">
            <div className="flex items-center gap-2.5">
              <div className="bg-accent text-accent-foreground flex h-8 w-8 items-center justify-center rounded-md">
                <Users className="h-4 w-4" aria-hidden="true" />
              </div>
              <CardTitle>{t('teams.overview.membersSectionTitle')}</CardTitle>
            </div>
            <CardDescription>
              {t('teams.overview.membersSectionDescription')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="ghost" size="sm" className="text-primary -ml-2">
              <Link to={`/teams/${team.id}/members`}>
                <span>
                  {canManageTeam
                    ? t('teams.overview.manageMembers')
                    : t('teams.overview.viewMembers')}
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-4">
            <div className="flex items-center gap-2.5">
              <div className="bg-muted text-muted-foreground flex h-8 w-8 items-center justify-center rounded-md">
                <Kanban className="h-4 w-4" aria-hidden="true" />
              </div>
              <CardTitle>{t('teams.overview.boardsSectionTitle')}</CardTitle>
            </div>
            <CardDescription>
              {t('teams.overview.boardsSectionDescription')}
            </CardDescription>
          </CardHeader>
        </Card>
      </div>

      {canManageTeam && (
        <RenameTeamCard
          key={`${team.id}:${team.name}`}
          teamId={team.id}
          currentName={team.name}
        />
      )}
    </div>
  );
}

export default TeamOverviewPage;
