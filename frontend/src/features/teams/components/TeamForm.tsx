import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { translateApiError } from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';

const MAX_TEAM_NAME_LENGTH = 100;

interface TeamFormProps {
  initialName?: string;
  submitLabel: string;
  submittingLabel: string;
  isPending: boolean;
  error: unknown;
  onSubmit: (name: string) => void;
}

export function TeamForm({
  initialName = '',
  submitLabel,
  submittingLabel,
  isPending,
  error,
  onSubmit,
}: TeamFormProps) {
  const { t } = useTranslation();
  const nameId = useId();

  const [name, setName] = useState(initialName);
  const [clientError, setClientError] = useState<string | null>(null);

  const apiError = error ? translateApiError(error, t) : null;
  const fieldError = clientError ?? apiError?.fieldErrors.name;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();

    if (!trimmed) {
      setClientError(t('teams.create.validationNameRequired'));
      return;
    }
    if (trimmed.length > MAX_TEAM_NAME_LENGTH) {
      setClientError(
        t('teams.create.validationNameMaxLength', { max: MAX_TEAM_NAME_LENGTH }),
      );
      return;
    }

    setClientError(null);
    onSubmit(trimmed);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {apiError && !apiError.fieldErrors.name && (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
        >
          {apiError.message}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor={nameId}>{t('teams.create.nameLabel')}</Label>
        <Input
          id={nameId}
          name="name"
          type="text"
          maxLength={MAX_TEAM_NAME_LENGTH}
          placeholder={t('teams.create.namePlaceholder')}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (clientError) {
              setClientError(null);
            }
          }}
          aria-invalid={Boolean(fieldError)}
          disabled={isPending}
          autoFocus
        />
        {fieldError && <p className="text-destructive text-xs">{fieldError}</p>}
      </div>

      <Button type="submit" disabled={isPending}>
        {isPending ? submittingLabel : submitLabel}
      </Button>
    </form>
  );
}
