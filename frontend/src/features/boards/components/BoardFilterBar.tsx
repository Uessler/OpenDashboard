import { useEffect, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Member } from '@/features/teams/api/teamsApi';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import type { Label, Status } from '../api/boardsApi';
import {
  type BoardFilterState,
  EMPTY_BOARD_FILTERS,
  hasActiveFilters,
} from '../lib/boardFilters';
import { getLabelColorStyle } from '../lib/labelColors';
import { PRIORITY_VALUES } from '../lib/priorityMeta';

const ASSIGNEE_ALL_SENTINEL = '__all__';

interface BoardFilterBarProps {
  filters: BoardFilterState;
  mine?: boolean;
  statuses: Status[];
  labels: Label[];
  members: Member[];
  onChange: (patch: Partial<BoardFilterState>) => void;
  onToggleMine?: () => void;
  onClearAll?: () => void;
}

function MultiSelectFilter({
  label,
  selected,
  options,
  emptyText,
  onToggle,
}: {
  label: string;
  selected: string[];
  options: Array<{ value: string; label: string; dotClass?: string }>;
  emptyText?: string;
  onToggle: (value: string) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            'h-9 gap-1.5 px-3 text-xs font-medium',
            selected.length > 0 &&
              'border-primary/40 bg-accent/50 text-accent-foreground',
          )}
        >
          <span>{label}</span>
          {selected.length > 0 && (
            <Badge
              variant="accent"
              className="h-4 min-w-4 justify-center px-1 text-[10px]"
            >
              {selected.length}
            </Badge>
          )}
          <ChevronDown className="text-muted-foreground h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-1.5">
        {options.length === 0 ? (
          <p className="text-muted-foreground px-2.5 py-2 text-xs">{emptyText}</p>
        ) : (
          <div
            role="menu"
            aria-label={label}
            className="max-h-60 space-y-0.5 overflow-y-auto"
          >
            {options.map((option) => {
              const isChecked = selected.includes(option.value);
              return (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={isChecked}
                  onClick={() => onToggle(option.value)}
                  className={cn(
                    'hover:bg-muted focus-visible:ring-ring flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none',
                    isChecked && 'bg-accent/60 text-accent-foreground font-medium',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {option.dotClass && (
                      <span
                        className={cn('h-2 w-2 shrink-0 rounded-full', option.dotClass)}
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{option.label}</span>
                  </span>
                  {isChecked && (
                    <Check
                      className="text-primary h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function toggleInList(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function BoardFilterBar({
  filters,
  mine = false,
  statuses,
  labels,
  members,
  onChange,
  onToggleMine,
  onClearAll,
}: BoardFilterBarProps) {
  const { t } = useTranslation();
  const active = hasActiveFilters(filters) || mine;
  const [draftQuery, setDraftQuery] = useState<string | null>(null);
  const searchValue = draftQuery ?? filters.q;

  useEffect(() => {
    if (draftQuery === null) {
      return;
    }
    const timer = setTimeout(() => {
      onChange({ q: draftQuery });
      setDraftQuery(null);
    }, 250);
    return () => clearTimeout(timer);
  }, [draftQuery, onChange]);

  return (
    <div className="border-border bg-card flex flex-wrap items-center gap-2 rounded-xl border p-2.5">
      {/* Search */}
      <div className="relative w-full min-w-0 sm:w-auto sm:max-w-xs sm:min-w-[13rem] sm:flex-1">
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={searchValue}
          onChange={(event) => setDraftQuery(event.target.value)}
          placeholder={t('boards.filters.searchPlaceholder')}
          aria-label={t('boards.filters.searchLabel')}
          className="h-9 pr-7 pl-8 text-xs"
        />
        {searchValue && (
          <button
            type="button"
            onClick={() => {
              setDraftQuery(null);
              onChange({ q: '' });
            }}
            aria-label={t('common.clear')}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 focus-visible:ring-2 focus-visible:outline-none"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Client-side "Only mine" toggle (keeps drag enabled) */}
      {onToggleMine && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={mine}
          onClick={onToggleMine}
          className={cn(
            'h-9 px-3 text-xs font-medium',
            mine && 'border-primary/40 bg-accent/50 text-accent-foreground',
          )}
        >
          {t('boards.filters.onlyMine')}
        </Button>
      )}

      {/* Status multi-select */}
      <MultiSelectFilter
        label={t('boards.filters.status')}
        selected={filters.status}
        options={statuses.map((s) => ({ value: s.id, label: s.name }))}
        onToggle={(id) => onChange({ status: toggleInList(filters.status, id) })}
      />

      {/* Priority multi-select */}
      <MultiSelectFilter
        label={t('boards.filters.priority')}
        selected={filters.priority}
        options={PRIORITY_VALUES.map((priority) => ({
          value: priority,
          label: t(`tasks.priorities.${priority}`),
        }))}
        onToggle={(priority) =>
          onChange({ priority: toggleInList(filters.priority, priority) })
        }
      />

      {/* Assignee select */}
      <Select
        value={filters.assignee || ASSIGNEE_ALL_SENTINEL}
        onValueChange={(value) =>
          onChange({ assignee: value === ASSIGNEE_ALL_SENTINEL ? '' : value })
        }
      >
        <SelectTrigger
          className={cn(
            'h-9 w-auto min-w-[9.5rem] text-xs',
            filters.assignee && 'border-primary/40 bg-accent/50 text-accent-foreground',
          )}
          aria-label={t('boards.filters.assignee')}
        >
          <SelectValue placeholder={t('boards.filters.assignee')} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ASSIGNEE_ALL_SENTINEL}>
            {t('boards.filters.assigneeAll')}
          </SelectItem>
          <SelectItem value="me">{t('boards.filters.assigneeMe')}</SelectItem>
          <SelectItem value="none">{t('boards.filters.assigneeNone')}</SelectItem>
          {members.map((member) => (
            <SelectItem key={member.userId} value={member.userId}>
              {member.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Labels multi-select */}
      <MultiSelectFilter
        label={t('boards.filters.label')}
        selected={filters.label}
        emptyText={t('boards.filters.noLabels')}
        options={labels.map((label) => ({
          value: label.id,
          label: label.name,
          dotClass: getLabelColorStyle(label.color).dot,
        }))}
        onToggle={(id) => onChange({ label: toggleInList(filters.label, id) })}
      />

      {/* Due by date */}
      <div className="flex items-center gap-1.5">
        <Input
          type="date"
          value={filters.dueBy}
          onChange={(event) => onChange({ dueBy: event.target.value })}
          aria-label={t('boards.filters.dueBy')}
          title={t('boards.filters.dueBy')}
          className={cn(
            'h-9 w-[9.25rem] text-xs',
            filters.dueBy && 'border-primary/40 bg-accent/50',
          )}
        />
      </div>

      {active && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground h-9 px-2.5 text-xs"
          onClick={() => {
            if (onClearAll) {
              onClearAll();
            } else {
              onChange(EMPTY_BOARD_FILTERS);
            }
          }}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('boards.filters.clearAll')}</span>
        </Button>
      )}
    </div>
  );
}
