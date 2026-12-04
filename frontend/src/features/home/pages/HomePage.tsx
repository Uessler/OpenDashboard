import { Kanban, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCurrentUser } from '@/features/auth/api/authApi';
import { Badge } from '@/shared/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Skeleton } from '@/shared/ui/skeleton';

export function HomePage() {
  const { t } = useTranslation();
  const { data: user, isPending } = useCurrentUser();

  if (isPending || !user) {
    return (
      <div className="space-y-8">
        <div className="space-y-2.5">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <header className="space-y-2">
        <h1 className="text-foreground text-3xl font-semibold tracking-tight">
          {t('home.greeting', { name: user.name })}
        </h1>
        <p className="text-muted-foreground max-w-2xl text-sm leading-relaxed">
          {t('home.subtitle')}
        </p>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-4">
            <CardTitle>{t('home.accountCard.title')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="space-y-3 text-sm">
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground text-xs font-medium">
                  {t('home.accountCard.emailLabel')}
                </dt>
                <dd className="text-foreground truncate font-medium">{user.email}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-muted-foreground text-xs font-medium">
                  {t('home.accountCard.localeLabel')}
                </dt>
                <dd>
                  <Badge variant="outline">{user.locale}</Badge>
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-4">
            <CardTitle>{t('home.upcomingCard.title')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="bg-accent text-accent-foreground mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md">
                <Users className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-0.5">
                <p className="text-foreground text-sm font-medium">
                  {t('home.upcomingCard.teamsTitle')}
                </p>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  {t('home.upcomingCard.teamsDescription')}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="bg-accent text-accent-foreground mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md">
                <Kanban className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-0.5">
                <p className="text-foreground text-sm font-medium">
                  {t('home.upcomingCard.boardsTitle')}
                </p>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  {t('home.upcomingCard.boardsDescription')}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default HomePage;
