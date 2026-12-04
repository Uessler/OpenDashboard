import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { BrandMark } from './BrandMark';
import { LanguageSwitcher } from './LanguageSwitcher';

export function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <div className="bg-background flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="focus:bg-primary focus:text-primary-foreground focus:ring-ring sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:ring-2 focus:outline-none"
      >
        {t('nav.skipToContent')}
      </a>

      <header className="border-border bg-card/90 flex h-[var(--topbar-height)] items-center justify-between border-b px-4 backdrop-blur-xs md:px-8">
        <Link
          to="/"
          className="text-foreground focus-visible:ring-ring flex items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <BrandMark className="h-7 w-7" />
          <span className="text-sm font-semibold tracking-tight">{t('app.name')}</span>
        </Link>
        <LanguageSwitcher />
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-5 py-12 focus:outline-none"
      >
        <Card className="w-full max-w-md">
          <CardContent className="flex flex-col items-center gap-5 p-7 text-center">
            <Badge variant="accent">{t('notFound.badge')}</Badge>
            <div className="space-y-2">
              <h1 className="text-foreground text-2xl font-semibold tracking-tight">
                {t('notFound.title')}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                {t('notFound.description')}
              </p>
            </div>
            <Button asChild>
              <Link to="/">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>{t('notFound.backHome')}</span>
              </Link>
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

export default NotFoundPage;
