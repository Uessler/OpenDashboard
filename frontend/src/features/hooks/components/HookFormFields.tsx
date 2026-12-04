import { Check, Mail } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Status } from '@/features/boards/api/boardsApi';
import type { Member } from '@/features/teams/api/teamsApi';
import { getInitials } from '@/shared/lib/initials';
import { cn } from '@/shared/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/shared/ui/avatar';
import { Badge } from '@/shared/ui/badge';
import { Label as FormLabel } from '@/shared/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import type { HookTrigger } from '../api/hooksApi';
import { getDefaultTargetStatusId, type HookDraft } from '../lib/hookDraft';

interface HookFormFieldsProps {
  value: HookDraft;
  statuses: Status[];
  members: Member[];
  currentUserId?: string;
  disabled?: boolean;
  errorMessage?: string | null;
  formerMembersRemoved?: boolean;
  onChange: (next: HookDraft) => void;
}

export function HookFormFields({
  value,
  statuses,
  members,
  currentUserId,
  disabled = false,
  errorMessage,
  formerMembersRemoved = false,
  onChange,
}: HookFormFieldsProps) {
  const { t } = useTranslation();

  function handleTriggerChange(nextTrigger: HookTrigger) {
    if (nextTrigger === 'ANY_CHANGE') {
      onChange({
        ...value,
        trigger: nextTrigger,
        targetStatusId: null,
      });
      return;
    }

    onChange({
      ...value,
      trigger: nextTrigger,
      targetStatusId: value.targetStatusId ?? getDefaultTargetStatusId(statuses),
    });
  }

  function handleToggleRecipient(userId: string) {
    const exists = value.recipientIds.includes(userId);
    const nextIds = exists
      ? value.recipientIds.filter((id) => id !== userId)
      : [...value.recipientIds, userId];
    onChange({
      ...value,
      recipientIds: nextIds,
    });
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <FormLabel className="text-xs">{t('hooks.triggerLabel')}</FormLabel>
          <Select
            value={value.trigger}
            onValueChange={(next) => handleTriggerChange(next as HookTrigger)}
            disabled={disabled}
          >
            <SelectTrigger aria-label={t('hooks.triggerLabel')} className="h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="STATUS_CHANGED_TO">
                {t('hooks.triggers.STATUS_CHANGED_TO')}
              </SelectItem>
              <SelectItem value="ANY_CHANGE">{t('hooks.triggers.ANY_CHANGE')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {value.trigger === 'STATUS_CHANGED_TO' ? (
          <div className="space-y-1.5">
            <FormLabel className="text-xs">{t('hooks.targetStatusLabel')}</FormLabel>
            <Select
              value={value.targetStatusId ?? ''}
              onValueChange={(nextStatusId) =>
                onChange({ ...value, targetStatusId: nextStatusId })
              }
              disabled={disabled || statuses.length === 0}
            >
              <SelectTrigger
                aria-label={t('hooks.targetStatusLabel')}
                className="h-9 text-xs"
              >
                <SelectValue placeholder={t('hooks.targetStatusPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {statuses.map((status) => (
                  <SelectItem key={status.id} value={status.id}>
                    {status.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <div className="space-y-1.5">
            <FormLabel className="text-xs">{t('hooks.channelLabel')}</FormLabel>
            <div className="flex h-9 items-center">
              <Badge variant="secondary" className="gap-1.5 text-xs font-normal">
                <Mail className="h-3 w-3" aria-hidden="true" />
                <span>{t('hooks.channels.EMAIL')}</span>
              </Badge>
            </div>
          </div>
        )}
      </div>

      {value.trigger === 'STATUS_CHANGED_TO' && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">{t('hooks.channelLabel')}</span>
          <Badge variant="secondary" className="gap-1 text-[11px] font-normal">
            <Mail className="h-3 w-3" aria-hidden="true" />
            <span>{t('hooks.channels.EMAIL')}</span>
          </Badge>
        </div>
      )}

      <div className="space-y-1.5">
        <FormLabel className="text-xs">{t('hooks.recipientsLabel')}</FormLabel>
        {members.length === 0 ? (
          <p className="text-muted-foreground text-xs">{t('hooks.recipientsEmpty')}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {members.map((member) => {
              const selected = value.recipientIds.includes(member.userId);
              const isSelf = member.userId === currentUserId;
              return (
                <button
                  key={member.userId}
                  type="button"
                  role="checkbox"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => handleToggleRecipient(member.userId)}
                  className={cn(
                    'focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60',
                    selected
                      ? 'border-primary/40 bg-primary/10 text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted',
                  )}
                >
                  <Avatar className="h-4 w-4 shrink-0" aria-hidden="true">
                    {member.avatarUrl ? (
                      <AvatarImage
                        src={member.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                      />
                    ) : null}
                    <AvatarFallback className="text-[8px]">
                      {getInitials(member.name)}
                    </AvatarFallback>
                  </Avatar>
                  <span className="max-w-[10rem] truncate">
                    {isSelf
                      ? t('hooks.recipientSelf', { name: member.name })
                      : member.name}
                  </span>
                  {selected && (
                    <Check className="text-primary h-3 w-3 shrink-0" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        )}
        {formerMembersRemoved && (
          <p className="text-muted-foreground text-[11px]">
            {t('hooks.formerMembersRemovedNote')}
          </p>
        )}
      </div>

      {errorMessage && (
        <p role="alert" className="text-destructive text-xs">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
