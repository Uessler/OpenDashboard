import { cn } from '@/shared/lib/utils';
import { getLabelColorStyle } from '../lib/labelColors';

interface LabelPillProps {
  name: string;
  color: string;
  className?: string;
}

export function LabelPill({ name, color, className }: LabelPillProps) {
  const style = getLabelColorStyle(color);

  return (
    <span
      className={cn(
        'inline-flex max-w-[10rem] items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        style.pill,
        className,
      )}
    >
      <span
        className={cn('h-1.5 w-1.5 shrink-0 rounded-full', style.dot)}
        aria-hidden="true"
      />
      <span className="truncate">{name}</span>
    </span>
  );
}
