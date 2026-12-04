import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useCurrentUser } from '@/features/auth/api/authApi';
import { Card, CardContent } from '@/shared/ui/card';
import { useCreateTeam, useTeams } from '../api/teamsApi';
import { TeamForm } from '../components/TeamForm';

export function CreateTeamPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: user } = useCurrentUser();
  const { data: teams } = useTeams();
  const createTeam = useCreateTeam();

  const isFirstTeam = (teams?.length ?? 0) === 0;

  return (
    <div className="mx-auto max-w-xl space-y-8">
      <header className="space-y-2">
        <h1 className="text-foreground text-3xl font-semibold tracking-tight">
          {isFirstTeam && user
            ? t('teams.create.firstTeamTitle', { name: user.name })
            : t('teams.create.title')}
        </h1>
        <p className="text-muted-foreground text-sm leading-relaxed">
          {isFirstTeam ? t('teams.create.firstTeamSubtitle') : t('teams.create.subtitle')}
        </p>
      </header>

      <Card>
        <CardContent className="p-6 sm:p-7">
          <TeamForm
            submitLabel={t('teams.create.submit')}
            submittingLabel={t('teams.create.submitting')}
            isPending={createTeam.isPending}
            error={createTeam.error}
            onSubmit={(name) => {
              createTeam.mutate(
                { name },
                {
                  onSuccess: (team) => {
                    void navigate(`/teams/${team.id}`);
                  },
                },
              );
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}

export default CreateTeamPage;
