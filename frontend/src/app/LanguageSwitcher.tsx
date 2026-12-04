import { useQueryClient } from '@tanstack/react-query';
import { Check, Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  CURRENT_USER_QUERY_KEY,
  type CurrentUser,
  useUpdateLocale,
} from '@/features/auth/api/authApi';
import {
  normalizeLanguage,
  SUPPORTED_LANGUAGES,
  type SupportedLanguage,
} from '@/locales/i18n';
import { translateApiError } from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

interface LanguageSwitcherProps {
  onError?: (message: string) => void;
}

export function LanguageSwitcher({ onError }: LanguageSwitcherProps) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const updateLocale = useUpdateLocale();
  const currentLanguage = normalizeLanguage(i18n.resolvedLanguage ?? i18n.language);

  function handleSelect(language: SupportedLanguage) {
    const previousLanguage = currentLanguage;
    void i18n.changeLanguage(language);

    const currentUser = queryClient.getQueryData<CurrentUser>(CURRENT_USER_QUERY_KEY);
    if (currentUser) {
      updateLocale.mutate(
        { locale: language },
        {
          onError: (error) => {
            void i18n.changeLanguage(previousLanguage);
            onError?.(translateApiError(error, t).message);
          },
        },
      );
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground h-8 gap-1.5 px-2.5"
          aria-label={t('language.buttonLabel', {
            code: t(`language.short.${currentLanguage}`),
          })}
          disabled={updateLocale.isPending}
        >
          <Globe className="h-4 w-4" aria-hidden="true" />
          <span className="text-xs font-medium">
            {t(`language.short.${currentLanguage}`)}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>{t('language.label')}</DropdownMenuLabel>
        {SUPPORTED_LANGUAGES.map((language) => {
          const isActive = currentLanguage === language;
          return (
            <DropdownMenuItem
              key={language}
              onSelect={() => handleSelect(language)}
              className="justify-between"
            >
              <span>{t(`language.${language}`)}</span>
              {isActive && <Check className="text-primary h-4 w-4" aria-hidden="true" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
