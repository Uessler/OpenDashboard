import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { translateApiError } from '@/shared/api/problemDetail';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { useDevLogin } from '../api/authApi';

const MAX_EMAIL_LENGTH = 254;
const MAX_NAME_LENGTH = 200;

interface DevLoginFormProps {
  onSuccess?: () => void;
}

export function DevLoginForm({ onSuccess }: DevLoginFormProps) {
  const { t } = useTranslation();
  const emailId = useId();
  const nameId = useId();

  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [clientErrors, setClientErrors] = useState<{ email?: string; name?: string }>({});

  const devLogin = useDevLogin();

  const apiError = devLogin.error ? translateApiError(devLogin.error, t) : null;
  const emailError = clientErrors.email ?? apiError?.fieldErrors.email;
  const nameError = clientErrors.name ?? apiError?.fieldErrors.name;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();
    const nextErrors: { email?: string; name?: string } = {};

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      nextErrors.email = t('auth.login.validationEmailRequired');
    } else if (trimmedEmail.length > MAX_EMAIL_LENGTH) {
      nextErrors.email = t('auth.login.validationEmailMaxLength', {
        max: MAX_EMAIL_LENGTH,
      });
    }

    if (!trimmedName) {
      nextErrors.name = t('auth.login.validationNameRequired');
    } else if (trimmedName.length > MAX_NAME_LENGTH) {
      nextErrors.name = t('auth.login.validationNameMaxLength', {
        max: MAX_NAME_LENGTH,
      });
    }

    if (nextErrors.email || nextErrors.name) {
      setClientErrors(nextErrors);
      return;
    }

    setClientErrors({});
    devLogin.mutate(
      { email: trimmedEmail, name: trimmedName },
      {
        onSuccess: () => {
          onSuccess?.();
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="flex items-center justify-between">
        <h2 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          {t('auth.login.devSectionTitle')}
        </h2>
        <Badge variant="accent">{t('auth.login.devBadge')}</Badge>
      </div>

      {apiError && (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
        >
          {apiError.message}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor={emailId}>{t('auth.login.emailLabel')}</Label>
        <Input
          id={emailId}
          name="email"
          type="email"
          autoComplete="email"
          maxLength={MAX_EMAIL_LENGTH}
          placeholder={t('auth.login.emailPlaceholder')}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            if (clientErrors.email) {
              setClientErrors((prev) => ({ ...prev, email: undefined }));
            }
          }}
          aria-invalid={Boolean(emailError)}
          disabled={devLogin.isPending}
        />
        {emailError && <p className="text-destructive text-xs">{emailError}</p>}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={nameId}>{t('auth.login.nameLabel')}</Label>
        <Input
          id={nameId}
          name="name"
          type="text"
          autoComplete="name"
          maxLength={MAX_NAME_LENGTH}
          placeholder={t('auth.login.namePlaceholder')}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (clientErrors.name) {
              setClientErrors((prev) => ({ ...prev, name: undefined }));
            }
          }}
          aria-invalid={Boolean(nameError)}
          disabled={devLogin.isPending}
        />
        {nameError && <p className="text-destructive text-xs">{nameError}</p>}
      </div>

      <Button
        type="submit"
        variant="secondary"
        className="w-full"
        disabled={devLogin.isPending}
      >
        {devLogin.isPending ? t('auth.login.devSubmitting') : t('auth.login.devSubmit')}
      </Button>
    </form>
  );
}
