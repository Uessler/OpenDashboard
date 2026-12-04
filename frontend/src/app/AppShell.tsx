import { useState } from 'react';
import { Home, Menu, Users, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useLocation, useParams } from 'react-router';
import { useCurrentUser } from '@/features/auth/api/authApi';
import { UserMenu } from '@/features/auth/components/UserMenu';
import { SidebarBoardsSection } from '@/features/boards/components/SidebarBoardsSection';
import { TeamSwitcher } from '@/features/teams/components/TeamSwitcher';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Separator } from '@/shared/ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/shared/ui/sheet';
import { BrandMark } from './BrandMark';
import { LanguageSwitcher } from './LanguageSwitcher';

interface SidebarContentProps {
  activeTeamId?: string;
  onNavigate?: () => void;
}

function SidebarContent({ activeTeamId, onNavigate }: SidebarContentProps) {
  const { t } = useTranslation();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[var(--topbar-height)] items-center gap-2.5 px-5">
        <Link
          to="/"
          onClick={onNavigate}
          className="text-foreground focus-visible:ring-ring flex items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <BrandMark className="h-7 w-7" />
          <span className="text-sm font-semibold tracking-tight">{t('app.name')}</span>
        </Link>
      </div>

      <Separator />

      <div className="px-3 pt-4">
        <TeamSwitcher activeTeamId={activeTeamId} onNavigate={onNavigate} />
      </div>

      <nav
        aria-label={t('nav.primaryLabel')}
        className="flex flex-1 flex-col gap-6 overflow-y-auto px-3 py-5"
      >
        {activeTeamId && (
          <>
            <div className="space-y-1">
              <NavLink
                to={`/teams/${activeTeamId}`}
                end
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'focus-visible:ring-ring flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                    isActive
                      ? 'bg-accent text-accent-foreground'
                      : 'text-sidebar-foreground hover:bg-muted',
                  )
                }
              >
                <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('nav.home')}</span>
              </NavLink>

              <NavLink
                to={`/teams/${activeTeamId}/members`}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'focus-visible:ring-ring flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                    isActive
                      ? 'bg-accent text-accent-foreground'
                      : 'text-sidebar-foreground hover:bg-muted',
                  )
                }
              >
                <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('nav.members')}</span>
              </NavLink>
            </div>

            <SidebarBoardsSection teamId={activeTeamId} onNavigate={onNavigate} />
          </>
        )}
      </nav>
    </div>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const { teamId, boardId } = useParams<{ teamId?: string; boardId?: string }>();
  const location = useLocation();
  const { data: user } = useCurrentUser();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const isWideBoardWorkspace =
    Boolean(boardId) && !location.pathname.endsWith('/settings');

  return (
    <div className="bg-background flex min-h-screen w-full max-w-full overflow-x-clip">
      <a
        href="#main-content"
        className="focus:bg-primary focus:text-primary-foreground focus:ring-ring sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:ring-2 focus:outline-none"
      >
        {t('nav.skipToContent')}
      </a>

      {/* Desktop sidebar */}
      <aside
        aria-label={t('nav.sidebarLabel')}
        className="border-sidebar-border bg-sidebar hidden w-[var(--sidebar-width)] shrink-0 border-r md:block"
      >
        <div className="sticky top-0 h-screen">
          <SidebarContent activeTeamId={teamId} />
        </div>
      </aside>

      {/* Mobile navigation drawer (Radix Sheet with built-in focus trap and Escape handling) */}
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent
          side="left"
          closeLabel={t('nav.closeMenu')}
          className="border-sidebar-border bg-sidebar w-[var(--sidebar-width)] max-w-[85vw] p-0 md:hidden"
        >
          <SheetTitle className="sr-only">{t('nav.mobileMenuLabel')}</SheetTitle>
          <SheetDescription className="sr-only">{t('nav.primaryLabel')}</SheetDescription>
          <SidebarContent
            activeTeamId={teamId}
            onNavigate={() => setMobileNavOpen(false)}
          />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-border bg-card/90 sticky top-0 z-30 flex h-[var(--topbar-height)] items-center justify-between gap-2 border-b px-4 backdrop-blur-xs md:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 md:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label={t('nav.openMenu')}
              aria-expanded={mobileNavOpen}
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </Button>
            <div className="flex min-w-0 items-center gap-2 md:hidden">
              <BrandMark className="h-6 w-6 shrink-0" />
              <span className="text-foreground truncate text-sm font-semibold tracking-tight">
                {t('app.name')}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <LanguageSwitcher onError={(message) => setActionError(message)} />
            {user && (
              <UserMenu
                user={user}
                onLogoutError={(message) => setActionError(message)}
              />
            )}
          </div>
        </header>

        {actionError && (
          <div className="border-destructive/20 bg-destructive/5 border-b px-4 py-2.5 md:px-10">
            <div
              role="alert"
              className="text-destructive mx-auto flex w-full max-w-5xl items-center justify-between gap-4 text-sm"
            >
              <span>{actionError}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive h-7 w-7 shrink-0"
                onClick={() => setActionError(null)}
                aria-label={t('common.dismiss')}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            'min-w-0 flex-1 focus:outline-none',
            isWideBoardWorkspace
              ? 'px-4 py-6 md:px-8 md:py-7'
              : 'px-4 py-8 sm:px-5 md:px-10 md:py-12',
          )}
        >
          <div
            className={cn(
              'mx-auto w-full min-w-0',
              isWideBoardWorkspace ? 'max-w-[96rem]' : 'max-w-4xl',
            )}
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
