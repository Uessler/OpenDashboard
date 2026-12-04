import { MailCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { BrandMark } from '@/app/BrandMark';
import { LanguageSwitcher } from '@/app/LanguageSwitcher';
import { useCurrentUser } from '@/features/auth/api/authApi';
import { UserMenu } from '@/features/auth/components/UserMenu';
import { ApiError, translateApiError } from '@/shared/api/problemDetail';
import { formatShortDate } from '@/shared/lib/formatDate';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Separator } from '@/shared/ui/separator';
import { useAcceptInvitation, useInvitationPreview } from '../api/teamsApi';
import { RoleBadge } from '../components/RoleBadge';

export function InvitePage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { token } = useParams<{ token: string }>();

  const { data: currentUser } = useCurrentUser();
  const {
    data: preview,
    isPending,
    isError,
    error,
    refetch,
    isFetching,
  } = useInvitationPreview(token);
  const acceptInvitation = useAcceptInvitation(token ?? '');

  const acceptError = acceptInvitation.error
    ? translateApiError(acceptInvitation.error, t)
    : null;

  function renderBody() {
    if (isPending) {
      return (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <div
              className="border-border border-t-primary h-5 w-5 animate-spin rounded-full border-2"
              aria-hidden="true"
            />
            <p className="text-muted-foreground text-sm">{t('teams.invite.loading')}</p>
          </CardContent>
        </Card>
      );
    }

    if (isError) {
      const translated = translateApiError(error, t);
      const isGone =
        (error instanceof ApiError && error.status === 410) ||
        translated.code === 'invitation.gone';
      const isNotFound = error instanceof ApiError && error.status === 404;

      if (isGone) {
        return (
          <Card>
            <CardContent className="space-y-4 p-7 text-center" role="alert">
              <div className="space-y-1.5">
                <h1 className="text-foreground text-xl font-semibold tracking-tight">
                  {t('teams.invite.goneTitle')}
                </h1>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  {translated.message}
                </p>
              </div>
              <Button asChild variant="outline">
                <Link to="/">{t('teams.invite.goHome')}</Link>
              </Button>
            </CardContent>
          </Card>
        );
      }

      if (isNotFound) {
        return (
          <Card>
            <CardContent className="space-y-4 p-7 text-center" role="alert">
              <div className="space-y-1.5">
                <h1 className="text-foreground text-xl font-semibold tracking-tight">
                  {t('teams.invite.notFoundTitle')}
                </h1>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  {t('teams.invite.notFoundDescription')}
                </p>
              </div>
              <Button asChild variant="outline">
                <Link to="/">{t('teams.invite.goHome')}</Link>
              </Button>
            </CardContent>
          </Card>
        );
      }

      return (
        <Card>
          <CardContent className="space-y-4 p-7 text-center" role="alert">
            <p className="text-muted-foreground text-sm leading-relaxed">
              {translated.message}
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

    if (!preview || preview.status !== 'PENDING') {
      return (
        <Card>
          <CardContent className="space-y-4 p-7 text-center" role="alert">
            <div className="space-y-1.5">
              <h1 className="text-foreground text-xl font-semibold tracking-tight">
                {t('teams.invite.goneTitle')}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {t('teams.invite.goneDescription')}
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to="/">{t('teams.invite.goHome')}</Link>
            </Button>
          </CardContent>
        </Card>
      );
    }

    const emailMismatch =
      Boolean(currentUser?.email) &&
      currentUser!.email.toLowerCase() !== preview.email.toLowerCase();

    return (
      <Card>
        <CardContent className="space-y-6 p-6 sm:p-7">
          <div className="space-y-2 text-center">
            <div className="bg-accent text-accent-foreground mx-auto flex h-10 w-10 items-center justify-center rounded-lg">
              <MailCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="text-foreground text-2xl font-semibold tracking-tight">
              {t('teams.invite.title')}
            </h1>
            <p className="text-muted-foreground text-sm leading-relaxed">
              {t('teams.invite.subtitle', {
                invitedBy: preview.invitedByName,
                teamName: preview.teamName,
              })}
            </p>
          </div>

          <Separator />

          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">{t('teams.invite.teamLabel')}</dt>
              <dd className="text-foreground font-medium">{preview.teamName}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">{t('teams.invite.roleLabel')}</dt>
              <dd>
                <RoleBadge role={preview.role} />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">{t('teams.invite.emailLabel')}</dt>
              <dd className="text-foreground truncate font-medium">{preview.email}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">{t('teams.invite.expiresLabel')}</dt>
              <dd className="text-foreground">
                {formatShortDate(preview.expiresAt, i18n.language)}
              </dd>
            </div>
          </dl>

          {emailMismatch && currentUser && (
            <div
              role="alert"
              className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
            >
              {t('teams.invite.wrongEmailWarning', {
                currentEmail: currentUser.email,
                inviteEmail: preview.email,
              })}
            </div>
          )}

          {acceptError && (
            <div
              role="alert"
              className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
            >
              {acceptError.message}
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled={acceptInvitation.isPending}
              onClick={() => {
                acceptInvitation.mutate(undefined, {
                  onSuccess: (team) => {
                    void navigate(`/teams/${team.id}`, { replace: true });
                  },
                });
              }}
            >
              {acceptInvitation.isPending
                ? t('teams.invite.accepting')
                : t('teams.invite.acceptButton')}
            </Button>
            <Button asChild variant="ghost" className="w-full">
              <Link to="/">{t('teams.invite.goHome')}</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="bg-background flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="focus:bg-primary focus:text-primary-foreground focus:ring-ring sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:ring-2 focus:outline-none"
      >
        {t('nav.skipToContent')}
      </a>

      <header className="border-border bg-card/90 flex h-14 items-center justify-between border-b px-4 backdrop-blur-xs sm:px-6">
        <Link
          to="/"
          className="focus-visible:ring-ring flex items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <BrandMark className="h-7 w-7" />
          <span className="text-foreground text-sm font-semibold tracking-tight">
            {t('app.name')}
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          {currentUser && <UserMenu user={currentUser} />}
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-4 py-12 focus:outline-none sm:px-6"
      >
        <div className="w-full max-w-[27rem]">{renderBody()}</div>
      </main>
    </div>
  );
}

export default InvitePage;
