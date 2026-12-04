import { cn } from '@/shared/lib/utils';

interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className }: BrandMarkProps) {
  return (
    <div
      className={cn(
        'bg-primary text-primary-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
        className,
      )}
      aria-hidden="true"
    >
      <svg
        className="h-4.5 w-4.5"
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect x="2.5" y="3" width="4" height="14" rx="1.25" fill="currentColor" />
        <rect
          x="8"
          y="3"
          width="4"
          height="9.5"
          rx="1.25"
          fill="currentColor"
          fillOpacity="0.82"
        />
        <rect
          x="13.5"
          y="3"
          width="4"
          height="12"
          rx="1.25"
          fill="currentColor"
          fillOpacity="0.58"
        />
      </svg>
    </div>
  );
}
