import { Check, Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  normalizeLanguage,
  SUPPORTED_LANGUAGES,
  type SupportedLanguage,
} from '@/locales/i18n';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  const currentLanguage = normalizeLanguage(i18n.resolvedLanguage ?? i18n.language);

  function handleSelect(language: SupportedLanguage) {
    void i18n.changeLanguage(language);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground h-8 gap-1.5 px-2.5"
          aria-label={t('language.label')}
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
