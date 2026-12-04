import { Bell, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Status } from '@/features/boards/api/boardsApi';
import type { Member } from '@/features/teams/api/teamsApi';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { MAX_HOOKS_PER_TASK } from '../api/hooksApi';
import { createDefaultHookDraft, type HookDraft } from '../lib/hookDraft';
import { HookFormFields } from './HookFormFields';

export interface DraftHookItem {
  key: string;
  draft: HookDraft;
}

interface CreateTaskHooksSectionProps {
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  items: DraftHookItem[];
  itemErrors: Record<string, string | null>;
  statuses: Status[];
  members: Member[];
  currentUserId?: string;
  disabled?: boolean;
  onAdd: (draft: HookDraft) => void;
  onUpdate: (key: string, next: HookDraft) => void;
  onRemove: (key: string) => void;
}

export function CreateTaskHooksSection({
  expanded,
  onExpandedChange,
  items,
  itemErrors,
  statuses,
  members,
  currentUserId,
  disabled = false,
  onAdd,
  onUpdate,
  onRemove,
}: CreateTaskHooksSectionProps) {
  const { t } = useTranslation();
  const limitReached = items.length >= MAX_HOOKS_PER_TASK;

  return (
    <div className="border-border rounded-lg border">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => onExpandedChange(!expanded)}
        className="hover:bg-muted/50 focus-visible:ring-ring flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <div className="flex items-center gap-2">
          <Bell className="text-muted-foreground h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="text-foreground text-sm font-medium">
            {t('hooks.sectionTitle')}
          </span>
          {items.length > 0 && (
            <Badge variant="secondary" className="text-[11px] tabular-nums">
              {items.length}
            </Badge>
          )}
        </div>
        {expanded ? (
          <ChevronDown className="text-muted-foreground h-4 w-4" aria-hidden="true" />
        ) : (
          <ChevronRight className="text-muted-foreground h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="border-border space-y-3 border-t px-3.5 py-3">
          <p className="text-muted-foreground text-xs">{t('hooks.sectionHint')}</p>

          {items.length > 0 && (
            <div className="space-y-3">
              {items.map((item) => (
                <div
                  key={item.key}
                  className="border-border/80 bg-muted/20 space-y-3 rounded-lg border p-3"
                >
                  <HookFormFields
                    value={item.draft}
                    statuses={statuses}
                    members={members}
                    currentUserId={currentUserId}
                    disabled={disabled}
                    errorMessage={itemErrors[item.key] ?? null}
                    onChange={(next) => onUpdate(item.key, next)}
                  />
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/5 hover:text-destructive h-7 text-xs"
                      disabled={disabled}
                      onClick={() => onRemove(item.key)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('hooks.removeDraftButton')}</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {limitReached ? (
            <p className="text-muted-foreground text-xs">
              {t('hooks.limitReached', { max: MAX_HOOKS_PER_TASK })}
            </p>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              disabled={disabled}
              onClick={() =>
                onAdd(createDefaultHookDraft(statuses, currentUserId, members))
              }
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('hooks.addButton')}</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
