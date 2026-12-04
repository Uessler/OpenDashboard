import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { type Location, useLocation, useNavigate } from 'react-router';
import { BrandMark } from '@/app/BrandMark';
import { LanguageSwitcher } from '@/app/LanguageSwitcher';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Separator } from '@/shared/ui/separator';
import { useCurrentUser } from '../api/authApi';
import { DevLoginForm } from '../components/DevLoginForm';
import { clearPostLoginRedirect, peekPostLoginRedirect } from '../lib/redirectStorage';

interface LoginPageProps {
  showDevLogin?: boolean;
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function LoginPage({ showDevLogin = import.meta.env.DEV }: LoginPageProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { data: user } = useCurrentUser();

  const redirectState = location.state as { from?: Location } | null;
  const stateTarget = redirectState?.from?.pathname
    ? `${redirectState.from.pathname}${redirectState.from.search ?? ''}`
    : null;

  useEffect(() => {
    if (!user) {
      return;
    }
    const target = peekPostLoginRedirect() ?? stateTarget ?? '/';
    clearPostLoginRedirect();
    void navigate(target, { replace: true });
  }, [navigate, stateTarget, user]);

  if (user) {
    return null;
  }

  return (
    <div className="bg-background flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="focus:bg-primary focus:text-primary-foreground focus:ring-ring sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:ring-2 focus:outline-none"
      >
        {t('nav.skipToContent')}
      </a>

      <header className="flex h-14 items-center justify-end px-4 sm:px-6">
        <LanguageSwitcher />
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-4 pb-16 focus:outline-none sm:px-6"
      >
        <div className="w-full max-w-[25rem] space-y-8">
          <div className="flex flex-col items-center space-y-3 text-center">
            <BrandMark className="h-10 w-10" />
            <div className="space-y-1.5">
              <h1 className="text-foreground text-2xl font-semibold tracking-tight">
                {t('auth.login.title')}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {t('auth.login.subtitle')}
              </p>
            </div>
          </div>

          <Card>
            <CardContent className="space-y-6 p-6 sm:p-7">
              <div className="space-y-3">
                <Button asChild variant="outline" size="lg" className="w-full gap-2.5">
                  <a href="/oauth2/authorization/google">
                    <GoogleIcon />
                    <span>{t('auth.login.googleButton')}</span>
                  </a>
                </Button>
                <p className="text-muted-foreground text-center text-xs">
                  {t('auth.login.footerHint')}
                </p>
              </div>

              {showDevLogin && (
                <>
                  <div className="relative flex items-center py-1">
                    <Separator className="flex-1" />
                    <span className="text-muted-foreground px-3 text-xs">
                      {t('auth.login.dividerOr')}
                    </span>
                    <Separator className="flex-1" />
                  </div>

                  <DevLoginForm />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}

export default LoginPage;
