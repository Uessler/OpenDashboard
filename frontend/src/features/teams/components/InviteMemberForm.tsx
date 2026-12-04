import { type FormEvent, useId, useState } from 'react';
import { MailPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { translateApiError } from '@/shared/api/problemDetail';
import { Button } from '@/shared/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import type { TeamRole } from '../api/teamsApi';

const MAX_EMAIL_LENGTH = 254;

interface InviteMemberFormProps {
  canInviteOwner: boolean;
  isPending: boolean;
  error: unknown;
  successEmail: string | null;
  onSubmit: (payload: { email: string; role: TeamRole }, onSuccess: () => void) => void;
  onResetFeedback?: () => void;
}

export function InviteMemberForm({
  canInviteOwner,
  isPending,
  error,
  successEmail,
  onSubmit,
  onResetFeedback,
}: InviteMemberFormProps) {
  const { t } = useTranslation();
  const emailId = useId();
  const roleId = useId();

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamRole>('MEMBER');
  const [clientError, setClientError] = useState<string | null>(null);

  const availableRoles: TeamRole[] = canInviteOwner
    ? ['MEMBER', 'ADMIN', 'OWNER']
    : ['MEMBER', 'ADMIN'];

  const effectiveRole: TeamRole = availableRoles.includes(role) ? role : 'MEMBER';
  const apiError = error ? translateApiError(error, t) : null;
  const emailError = clientError ?? apiError?.fieldErrors.email;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedEmail = email.trim();

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setClientError(t('teams.members.invite.validationEmailRequired'));
      return;
    }
    if (trimmedEmail.length > MAX_EMAIL_LENGTH) {
      setClientError(t('auth.login.validationEmailMaxLength', { max: MAX_EMAIL_LENGTH }));
      return;
    }

    setClientError(null);
    onSubmit({ email: trimmedEmail, role: effectiveRole }, () => {
      setEmail('');
    });
  }

  return (
    <Card>
      <CardHeader className="pb-4">
        <div className="flex items-center gap-2">
          <MailPlus className="text-primary h-4 w-4" aria-hidden="true" />
          <CardTitle>{t('teams.members.invite.title')}</CardTitle>
        </div>
        <CardDescription>{t('teams.members.invite.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {apiError && !apiError.fieldErrors.email && (
          <div
            role="alert"
            className="border-destructive/25 bg-destructive/5 text-destructive rounded-lg border px-3.5 py-2.5 text-sm"
          >
            {apiError.message}
          </div>
        )}

        {successEmail && !apiError && (
          <div
            role="status"
            className="border-primary/20 bg-accent/60 text-accent-foreground rounded-lg border px-3.5 py-2.5 text-sm"
          >
            {t('teams.members.invite.success', { email: successEmail })}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="grid gap-4 sm:grid-cols-[1fr_10rem_auto] sm:items-end"
          noValidate
        >
          <div className="space-y-1.5">
            <Label htmlFor={emailId}>{t('teams.members.invite.emailLabel')}</Label>
            <Input
              id={emailId}
              name="email"
              type="email"
              autoComplete="email"
              maxLength={MAX_EMAIL_LENGTH}
              placeholder={t('teams.members.invite.emailPlaceholder')}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (clientError) {
                  setClientError(null);
                }
                onResetFeedback?.();
              }}
              aria-invalid={Boolean(emailError)}
              disabled={isPending}
            />
            {emailError && <p className="text-destructive text-xs">{emailError}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={roleId}>{t('teams.members.invite.roleLabel')}</Label>
            <Select
              value={effectiveRole}
              onValueChange={(value) => setRole(value as TeamRole)}
              disabled={isPending}
            >
              <SelectTrigger id={roleId} aria-label={t('teams.members.invite.roleLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {availableRoles.map((option) => (
                  <SelectItem key={option} value={option}>
                    {t(`teams.roles.${option}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
            {isPending
              ? t('teams.members.invite.submitting')
              : t('teams.members.invite.submit')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
