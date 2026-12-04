import { LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { translateApiError } from '@/shared/api/problemDetail';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { type CurrentUser, useLogout } from '../api/authApi';

interface UserMenuProps {
  user: CurrentUser;
  onLogoutError?: (message: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  const first = parts[0]?.charAt(0) ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

export function UserMenu({ user, onLogoutError }: UserMenuProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const logout = useLogout();

  function handleLogout() {
    logout.mutate(undefined, {
      onSuccess: () => {
        void navigate('/login', { replace: true });
      },
      onError: (error) => {
        const translated = translateApiError(error, t);
        onLogoutError?.(translated.message);
      },
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-9 gap-2.5 rounded-full px-1.5 pr-3 text-left font-normal"
          aria-label={t('auth.menu.accountLabel')}
        >
          <Avatar className="h-7 w-7">
            {user.avatarUrl ? (
              <AvatarImage
                src={user.avatarUrl}
                alt={t('auth.menu.avatarAlt', { name: user.name })}
                referrerPolicy="no-referrer"
              />
            ) : null}
            <AvatarFallback>{getInitials(user.name)}</AvatarFallback>
          </Avatar>
          <span className="text-foreground hidden max-w-[10rem] truncate text-sm font-medium sm:inline">
            {user.name}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-0.5 py-0.5">
            <p className="text-foreground truncate text-sm font-medium">{user.name}</p>
            <p className="text-muted-foreground truncate text-xs">{user.email}</p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={handleLogout}
          disabled={logout.isPending}
          className="text-destructive focus:bg-destructive/5 focus:text-destructive"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>
            {logout.isPending ? t('auth.menu.loggingOut') : t('auth.menu.logout')}
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
