import { AlertCircle, ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/utils';
import { PRIORITY_BADGE_CLASS, type PriorityValue } from '../lib/priorityMeta';

interface PriorityBadgeProps {
  priority: PriorityValue;
  compact?: boolean;
}

const PRIORITY_ICON = {
  URGENT: AlertCircle,
  HIGH: ArrowUp,
  MEDIUM: Minus,
  LOW: ArrowDown,
} as const;

export function PriorityBadge({ priority, compact = false }: PriorityBadgeProps) {
  const { t } = useTranslation();
  const Icon = PRIORITY_ICON[priority];

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border font-medium',
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs',
        PRIORITY_BADGE_CLASS[priority],
      )}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{t(`tasks.priorities.${priority}`)}</span>
    </span>
  );
}
