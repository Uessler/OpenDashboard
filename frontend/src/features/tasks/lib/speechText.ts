export interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike | undefined;
}

export interface SpeechRecognitionEventLike {
  readonly results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function resolveSpeechLanguage(language?: string): string {
  return language?.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en-US';
}

export function mergeSpeechSegment(accumulated: string, next: string): string {
  const acc = accumulated.trim();
  const chunk = next.trim();
  if (!chunk) {
    return acc;
  }
  if (!acc) {
    return chunk;
  }
  if (chunk.toLowerCase().startsWith(acc.toLowerCase())) {
    return chunk;
  }
  return `${acc} ${chunk}`;
}

export function joinSpeechSegments(first: string, second: string): string {
  const left = first.trim();
  const right = second.trim();
  if (!left) {
    return right;
  }
  if (!right) {
    return left;
  }
  return `${left} ${right}`;
}

export interface SessionTranscript {
  finalText: string;
  interimText: string;
  fullText: string;
}

export function buildSessionTranscript(
  results: SpeechRecognitionResultListLike,
): SessionTranscript {
  let finalText = '';
  let interimText = '';

  for (let i = 0; i < results.length; i += 1) {
    const result = results[i];
    const transcript = result?.[0]?.transcript?.trim() ?? '';
    if (!result || !transcript) {
      continue;
    }
    if (result.isFinal) {
      finalText = mergeSpeechSegment(finalText, transcript);
    } else {
      interimText = mergeSpeechSegment(interimText, transcript);
    }
  }

  const fullText = mergeSpeechSegment(finalText, interimText);
  return { finalText, interimText, fullText };
}

export function capitalizeFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return '';
  }
  return trimmed.charAt(0).toLocaleUpperCase() + trimmed.slice(1);
}

export function appendSpokenText(existing: string, spoken: string): string {
  const added = spoken.trim();
  if (!added) {
    return existing;
  }
  const combined = joinSpeechSegments(existing, added);
  return capitalizeFirst(combined);
}

export type VoiceTaskField = 'title' | 'description';

export interface ApplyVoiceResultInput {
  field: VoiceTaskField;
  currentTitle: string;
  currentDescription: string;
  spokenText: string;
  maxTitleLength: number;
  maxDescriptionLength: number;
}

export interface ApplyVoiceResultOutput {
  title: string;
  description: string;
  titleOverflowed: boolean;
}

export function applyVoiceResultToFields({
  field,
  currentTitle,
  currentDescription,
  spokenText,
  maxTitleLength,
  maxDescriptionLength,
}: ApplyVoiceResultInput): ApplyVoiceResultOutput {
  if (!spokenText.trim()) {
    return {
      title: currentTitle,
      description: currentDescription,
      titleOverflowed: false,
    };
  }

  if (field === 'description') {
    const nextDescription = appendSpokenText(currentDescription, spokenText).slice(
      0,
      maxDescriptionLength,
    );
    return {
      title: currentTitle,
      description: nextDescription,
      titleOverflowed: false,
    };
  }

  const combinedTitle = appendSpokenText(currentTitle, spokenText);
  if (combinedTitle.length <= maxTitleLength) {
    return {
      title: combinedTitle,
      description: currentDescription,
      titleOverflowed: false,
    };
  }

  const candidate = combinedTitle.slice(0, maxTitleLength + 1);
  const lastSpace = candidate.lastIndexOf(' ');
  const splitIndex = lastSpace > 0 ? lastSpace : maxTitleLength;
  const nextTitle = combinedTitle.slice(0, splitIndex).trimEnd();
  const overflow = capitalizeFirst(combinedTitle.slice(splitIndex).trimStart());

  const existingDesc = currentDescription.trim();
  const mergedDesc = overflow
    ? existingDesc
      ? `${overflow}\n\n${existingDesc}`
      : overflow
    : currentDescription;

  return {
    title: nextTitle,
    description: mergedDesc.slice(0, maxDescriptionLength),
    titleOverflowed: Boolean(overflow),
  };
}
