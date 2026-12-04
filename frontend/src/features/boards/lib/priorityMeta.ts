export const PRIORITY_VALUES = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const;

export type PriorityValue = (typeof PRIORITY_VALUES)[number];

export const PRIORITY_WEIGHT: Record<PriorityValue, number> = {
  URGENT: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export const PRIORITY_BADGE_CLASS: Record<PriorityValue, string> = {
  URGENT: 'border-red-200 bg-red-50 text-red-700',
  HIGH: 'border-orange-200 bg-orange-50 text-orange-700',
  MEDIUM: 'border-zinc-200 bg-zinc-100 text-zinc-700',
  LOW: 'border-zinc-200 bg-card text-muted-foreground',
};
