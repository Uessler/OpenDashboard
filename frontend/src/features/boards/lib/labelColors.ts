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
    pill: 'border-zinc-200 bg-zinc-100 text-zinc-800',
    dot: 'bg-zinc-600',
  },
  red: {
    pill: 'border-red-200 bg-red-50 text-red-800',
    dot: 'bg-red-600',
  },
  orange: {
    pill: 'border-orange-200 bg-orange-50 text-orange-800',
    dot: 'bg-orange-600',
  },
  yellow: {
    pill: 'border-amber-200 bg-amber-50 text-amber-800',
    dot: 'bg-amber-600',
  },
  green: {
    pill: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    dot: 'bg-emerald-600',
  },
  teal: {
    pill: 'border-teal-200 bg-teal-50 text-teal-800',
    dot: 'bg-teal-600',
  },
  blue: {
    pill: 'border-sky-200 bg-sky-50 text-sky-800',
    dot: 'bg-sky-600',
  },
  indigo: {
    pill: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    dot: 'bg-indigo-600',
  },
  purple: {
    pill: 'border-purple-200 bg-purple-50 text-purple-800',
    dot: 'bg-purple-600',
  },
  pink: {
    pill: 'border-pink-200 bg-pink-50 text-pink-800',
    dot: 'bg-pink-600',
  },
};

export function getLabelColorStyle(color: string): LabelColorStyle {
  if (color in LABEL_COLOR_MAP) {
    return LABEL_COLOR_MAP[color as LabelColorKey];
  }
  return LABEL_COLOR_MAP.gray;
}
