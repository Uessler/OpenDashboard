import { useEffect, useState } from 'react';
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
          className="text-foreground flex items-center gap-2.5"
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
                    'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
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
                    'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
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

  useEffect(() => {
    if (!mobileNavOpen) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMobileNavOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileNavOpen]);

  return (
    <div className="bg-background flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="border-sidebar-border bg-sidebar hidden w-[var(--sidebar-width)] shrink-0 border-r md:block">
        <div className="sticky top-0 h-screen">
          <SidebarContent activeTeamId={teamId} />
        </div>
      </aside>

      {/* Mobile navigation drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="bg-foreground/20 fixed inset-0 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="border-sidebar-border bg-sidebar relative z-50 flex w-[var(--sidebar-width)] max-w-[80vw] flex-col border-r">
            <div className="absolute top-2.5 right-2.5">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileNavOpen(false)}
                aria-label={t('nav.closeMenu')}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <SidebarContent
              activeTeamId={teamId}
              onNavigate={() => setMobileNavOpen(false)}
            />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-border bg-card/90 sticky top-0 z-30 flex h-[var(--topbar-height)] items-center justify-between border-b px-4 backdrop-blur-xs md:px-8">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label={t('nav.openMenu')}
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </Button>
            <div className="flex items-center gap-2 md:hidden">
              <BrandMark className="h-6 w-6" />
              <span className="text-foreground text-sm font-semibold tracking-tight">
                {t('app.name')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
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
          <div className="border-destructive/20 bg-destructive/5 border-b px-5 py-2.5 md:px-10">
            <div
              role="alert"
              className="text-destructive mx-auto flex w-full max-w-5xl items-center justify-between gap-4 text-sm"
            >
              <span>{actionError}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive h-7 w-7"
                onClick={() => setActionError(null)}
                aria-label={t('common.dismiss')}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}

        <main
          className={cn(
            'flex-1',
            isWideBoardWorkspace
              ? 'px-4 py-6 md:px-8 md:py-7'
              : 'px-5 py-8 md:px-10 md:py-12',
          )}
        >
          <div
            className={cn(
              'mx-auto w-full',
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
