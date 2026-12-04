import { type FormEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { translateApiError } from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Skeleton } from '@/shared/ui/skeleton';
import { Textarea } from '@/shared/ui/textarea';

const MAX_BOARD_NAME_LENGTH = 120;
const MAX_BOARD_DESCRIPTION_LENGTH = 2000;

interface BoardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  submitLabel: string;
  initialName?: string;
  initialDescription?: string;
  isLoadingInitial?: boolean;
  formKey?: string;
  isPending: boolean;
  error: unknown;
  onSubmit: (values: { name: string; description: string }) => void;
}

function BoardDialogForm({
  title,
  description,
  submitLabel,
  initialName = '',
  initialDescription = '',
  isPending,
  error,
  onCancel,
  onSubmit,
}: Omit<BoardDialogProps, 'open' | 'onOpenChange'> & { onCancel: () => void }) {
  const { t } = useTranslation();
  const nameId = useId();
  const descriptionId = useId();

  const [name, setName] = useState(initialName);
  const [boardDescription, setBoardDescription] = useState(initialDescription);
  const [clientError, setClientError] = useState<string | null>(null);

  const apiError = error ? translateApiError(error, t) : null;
  const nameError = clientError ?? apiError?.fieldErrors.name;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setClientError(t('boards.createDialog.validationNameRequired'));
      return;
    }
    if (trimmedName.length > MAX_BOARD_NAME_LENGTH) {
      setClientError(
        t('boards.createDialog.validationNameMaxLength', { max: MAX_BOARD_NAME_LENGTH }),
      );
      return;
    }

    setClientError(null);
    onSubmit({ name: trimmedName, description: boardDescription.trim() });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>

      {apiError && !apiError.fieldErrors.name && (
        <div
          role="alert"
          className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
        >
          {apiError.message}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor={nameId}>{t('boards.createDialog.nameLabel')}</Label>
        <Input
          id={nameId}
          name="name"
          type="text"
          maxLength={MAX_BOARD_NAME_LENGTH}
          placeholder={t('boards.createDialog.namePlaceholder')}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (clientError) {
              setClientError(null);
            }
          }}
          aria-invalid={Boolean(nameError)}
          disabled={isPending}
          autoFocus
        />
        {nameError && <p className="text-destructive text-xs">{nameError}</p>}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={descriptionId}>{t('boards.createDialog.descriptionLabel')}</Label>
        <Textarea
          id={descriptionId}
          name="description"
          rows={3}
          maxLength={MAX_BOARD_DESCRIPTION_LENGTH}
          placeholder={t('boards.createDialog.descriptionPlaceholder')}
          value={boardDescription}
          onChange={(event) => setBoardDescription(event.target.value)}
          disabled={isPending}
        />
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? t('common.saving') : submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function BoardDialog({
  open,
  onOpenChange,
  isLoadingInitial = false,
  formKey,
  ...props
}: BoardDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        {open &&
          (isLoadingInitial ? (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>{props.title}</DialogTitle>
                <DialogDescription>{props.description}</DialogDescription>
              </DialogHeader>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <BoardDialogForm
              key={formKey ?? 'new-board'}
              {...props}
              onCancel={() => onOpenChange(false)}
            />
          ))}
      </DialogContent>
    </Dialog>
  );
}
