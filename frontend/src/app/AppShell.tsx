import { useCallback, useEffect, useId, useState } from 'react';
import { ChartColumn, Home, Menu, PanelLeft, Users, X } from 'lucide-react';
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
import { getSidebarCollapsed, setSidebarCollapsed } from './sidebarStorage';

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform =
    nav.userAgentData?.platform ?? navigator.platform ?? navigator.userAgent;
  return /mac|iphone|ipad|ipod/i.test(platform);
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tagName = target.tagName;
  if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  const contentEditableAttr = target.getAttribute('contenteditable');
  if (contentEditableAttr !== null && contentEditableAttr !== 'false') {
    return true;
  }
  return Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'));
}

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

              <NavLink
                to={`/teams/${activeTeamId}/reports`}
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
                <ChartColumn className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('nav.reports')}</span>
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
  const { teamId, boardId, taskId } = useParams<{
    teamId?: string;
    boardId?: string;
    taskId?: string;
  }>();
  const location = useLocation();
  const sidebarId = useId();
  const { data: user } = useCurrentUser();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsedState] = useState(() =>
    getSidebarCollapsed(),
  );
  const [hasToggledSidebar, setHasToggledSidebar] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const toggleSidebar = useCallback(() => {
    setHasToggledSidebar(true);
    setSidebarCollapsedState((prev) => {
      const next = !prev;
      setSidebarCollapsed(next);
      return next;
    });
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== 'b'
      ) {
        return;
      }
      if (
        isEditableElement(event.target) ||
        isEditableElement(document.activeElement) ||
        mobileNavOpen ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')
      ) {
        return;
      }
      event.preventDefault();
      toggleSidebar();
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileNavOpen, toggleSidebar]);

  const isTaskPage = Boolean(boardId && taskId);
  const isReportsPage = location.pathname.endsWith('/reports');
  const isTeamHomePage =
    Boolean(teamId) &&
    !boardId &&
    !location.pathname.endsWith('/members') &&
    !location.pathname.endsWith('/reports');
  const isWideBoardWorkspace =
    Boolean(boardId) && !location.pathname.endsWith('/settings');

  const sidebarToggleLabel = sidebarCollapsed
    ? t('nav.showSidebar')
    : t('nav.hideSidebar');
  const sidebarShortcut = isMacPlatform() ? '⌘B' : 'Ctrl+B';
  const sidebarToggleTitle = t('nav.toggleSidebarTitle', {
    label: sidebarToggleLabel,
    shortcut: sidebarShortcut,
  });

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
        id={sidebarId}
        aria-label={t('nav.sidebarLabel')}
        inert={sidebarCollapsed}
        className={cn(
          'border-sidebar-border bg-sidebar hidden shrink-0 overflow-clip md:block',
          hasToggledSidebar &&
            'transition-[width] duration-200 ease-in-out motion-reduce:transition-none',
          sidebarCollapsed ? 'w-0 border-r-0' : 'w-[var(--sidebar-width)] border-r',
        )}
      >
        <div className="sticky top-0 h-screen w-[var(--sidebar-width)]">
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

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="hidden shrink-0 md:inline-flex"
              onClick={toggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-controls={sidebarId}
              aria-label={sidebarToggleLabel}
              title={sidebarToggleTitle}
            >
              <PanelLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            {sidebarCollapsed && (
              <Link
                to="/"
                className="text-foreground focus-visible:ring-ring hidden min-w-0 items-center gap-2 rounded-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none md:flex"
              >
                <BrandMark className="h-6 w-6 shrink-0" />
                <span className="truncate text-sm font-semibold tracking-tight">
                  {t('app.name')}
                </span>
              </Link>
            )}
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
              isTaskPage || isReportsPage || isTeamHomePage
                ? 'max-w-[80rem]'
                : isWideBoardWorkspace
                  ? 'max-w-[96rem]'
                  : 'max-w-4xl',
            )}
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
