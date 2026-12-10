import { describe, expect, it } from 'vitest';
import {
  appendSpokenText,
  applyVoiceResultToFields,
  buildSessionTranscript,
  capitalizeFirst,
  mergeSpeechSegment,
  resolveSpeechLanguage,
  type SpeechRecognitionResultListLike,
} from './speechText';

function makeResultList(
  entries: Array<{ transcript: string; isFinal: boolean }>,
): SpeechRecognitionResultListLike {
  const list: Record<
    number,
    { isFinal: boolean; length: number; 0: { transcript: string } }
  > = {};
  entries.forEach((entry, index) => {
    list[index] = {
      isFinal: entry.isFinal,
      length: 1,
      0: { transcript: entry.transcript },
    };
  });
  return Object.assign(list, { length: entries.length });
}

describe('speechText', () => {
  it('resolves pt-BR for Portuguese locales and en-US otherwise', () => {
    expect(resolveSpeechLanguage('pt-BR')).toBe('pt-BR');
    expect(resolveSpeechLanguage('pt')).toBe('pt-BR');
    expect(resolveSpeechLanguage('en')).toBe('en-US');
    expect(resolveSpeechLanguage(undefined)).toBe('en-US');
  });

  it('replaces accumulated Chrome Android segments instead of duplicating them', () => {
    expect(mergeSpeechSegment('trocar', 'trocar o')).toBe('trocar o');
    expect(mergeSpeechSegment('Trocar', 'trocar o banner')).toBe('trocar o banner');
    expect(mergeSpeechSegment('corrigir login', 'no celular')).toBe(
      'corrigir login no celular',
    );

    const results = makeResultList([
      { transcript: 'trocar', isFinal: true },
      { transcript: 'trocar o', isFinal: true },
      { transcript: 'trocar o banner', isFinal: true },
    ]);
    expect(buildSessionTranscript(results)).toEqual({
      finalText: 'trocar o banner',
      interimText: '',
      fullText: 'trocar o banner',
    });
  });

  it('handles mixed final and interim Android accumulated results from scratch', () => {
    const results = makeResultList([
      { transcript: 'atualizar', isFinal: true },
      { transcript: 'atualizar o layout', isFinal: false },
    ]);
    expect(buildSessionTranscript(results).fullText).toBe('atualizar o layout');
  });

  it('appends spoken text with a space and capitalizes the first letter', () => {
    expect(capitalizeFirst('nova tarefa')).toBe('Nova tarefa');
    expect(appendSpokenText('', 'corrigir cabeçalho')).toBe('Corrigir cabeçalho');
    expect(appendSpokenText('Corrigir cabeçalho', 'no mobile')).toBe(
      'Corrigir cabeçalho no mobile',
    );
    expect(appendSpokenText('Já existe', '   ')).toBe('Já existe');
  });

  it('splits title overflow at the last space before limit and prepends it to description', () => {
    const longSpoken =
      'primeira parte longa do titulo que vai ultrapassar o limite maximo configurado para testar o corte no espaco correto';
    const result = applyVoiceResultToFields({
      field: 'title',
      currentTitle: '',
      currentDescription: 'Detalhes anteriores.',
      spokenText: longSpoken,
      maxTitleLength: 40,
      maxDescriptionLength: 500,
    });

    expect(result.titleOverflowed).toBe(true);
    expect(result.title.length).toBeLessThanOrEqual(40);
    expect(result.title).toBe('Primeira parte longa do titulo que vai');
    expect(result.description).toBe(
      'Ultrapassar o limite maximo configurado para testar o corte no espaco correto\n\nDetalhes anteriores.',
    );
  });

  it('respects maxDescriptionLength when appending description or overflowing title', () => {
    const result = applyVoiceResultToFields({
      field: 'description',
      currentTitle: 'Título',
      currentDescription: 'Base',
      spokenText: '1234567890',
      maxTitleLength: 200,
      maxDescriptionLength: 10,
    });

    expect(result.titleOverflowed).toBe(false);
    expect(result.description).toBe('Base 12345');
  });
});
