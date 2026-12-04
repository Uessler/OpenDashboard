export const LABEL_COLOR_KEYS = [
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'indigo',
  'purple',
  'pink',
] as const;

export type LabelColorKey = (typeof LABEL_COLOR_KEYS)[number];

interface LabelColorStyle {
  pill: string;
  dot: string;
}

const LABEL_COLOR_MAP: Record<LabelColorKey, LabelColorStyle> = {
  gray: {
    pill: 'border-zinc-200 bg-zinc-100 text-zinc-700',
    dot: 'bg-zinc-500',
  },
  red: {
    pill: 'border-red-200 bg-red-50 text-red-700',
    dot: 'bg-red-500',
  },
  orange: {
    pill: 'border-orange-200 bg-orange-50 text-orange-700',
    dot: 'bg-orange-500',
  },
  yellow: {
    pill: 'border-amber-200 bg-amber-50 text-amber-800',
    dot: 'bg-amber-500',
  },
  green: {
    pill: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dot: 'bg-emerald-500',
  },
  teal: {
    pill: 'border-teal-200 bg-teal-50 text-teal-700',
    dot: 'bg-teal-500',
  },
  blue: {
    pill: 'border-sky-200 bg-sky-50 text-sky-700',
    dot: 'bg-sky-500',
  },
  indigo: {
    pill: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    dot: 'bg-indigo-500',
  },
  purple: {
    pill: 'border-purple-200 bg-purple-50 text-purple-700',
    dot: 'bg-purple-500',
  },
  pink: {
    pill: 'border-pink-200 bg-pink-50 text-pink-700',
    dot: 'bg-pink-500',
  },
};

export function getLabelColorStyle(color: string): LabelColorStyle {
  if (color in LABEL_COLOR_MAP) {
    return LABEL_COLOR_MAP[color as LabelColorKey];
  }
  return LABEL_COLOR_MAP.gray;
}
