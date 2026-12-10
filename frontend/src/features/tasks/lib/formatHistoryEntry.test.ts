import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/locales/i18n';
import type { HistoryEntry } from '../api/tasksApi';
import { formatHistoryEntryMessage } from './formatHistoryEntry';

const ACTOR = { id: 'u1', name: 'Ana', avatarUrl: null };

function entry(
  field: HistoryEntry['field'],
  oldValue: HistoryEntry['oldValue'],
  newValue: HistoryEntry['newValue'],
): HistoryEntry {
  return {
    id: 'h1',
    actor: ACTOR,
    at: '2026-12-04T11:00:00Z',
    field,
    oldValue,
    newValue,
  };
}

describe('formatHistoryEntryMessage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
  });

  it('formats all history entry fields in pt-BR', () => {
    expect(formatHistoryEntryMessage(entry('created', null, null), i18n.t, 'pt-BR')).toBe(
      'Ana criou esta tarefa',
    );
    expect(
      formatHistoryEntryMessage(entry('title', 'Antes', 'Depois'), i18n.t, 'pt-BR'),
    ).toBe('Ana alterou o título de "Antes" para "Depois"');
    expect(
      formatHistoryEntryMessage(entry('description', null, 'Texto'), i18n.t, 'pt-BR'),
    ).toBe('Ana adicionou uma descrição');
    expect(
      formatHistoryEntryMessage(entry('description', 'Texto', null), i18n.t, 'pt-BR'),
    ).toBe('Ana removeu a descrição');
    expect(
      formatHistoryEntryMessage(entry('description', 'A', 'B'), i18n.t, 'pt-BR'),
    ).toBe('Ana atualizou a descrição');
    expect(
      formatHistoryEntryMessage(entry('priority', 'MEDIUM', 'URGENT'), i18n.t, 'pt-BR'),
    ).toBe('Ana alterou a prioridade de Média para Urgente');
    expect(
      formatHistoryEntryMessage(
        entry(
          'status',
          { id: 's1', name: 'A fazer' },
          { id: 's2', name: 'Em andamento' },
        ),
        i18n.t,
        'pt-BR',
      ),
    ).toBe('Ana alterou o status de A fazer para Em andamento');
    expect(
      formatHistoryEntryMessage(
        entry('assignee', null, { id: 'u2', name: 'Bruno' }),
        i18n.t,
        'pt-BR',
      ),
    ).toBe('Ana atribuiu a tarefa a Bruno');
    expect(
      formatHistoryEntryMessage(
        entry('assignee', { id: 'u2', name: 'Bruno' }, null),
        i18n.t,
        'pt-BR',
      ),
    ).toBe('Ana removeu o responsável Bruno');
    expect(
      formatHistoryEntryMessage(
        entry('labels', [], [{ id: 'l1', name: 'Bug', color: 'red' }]),
        i18n.t,
        'pt-BR',
      ),
    ).toBe('Ana adicionou a etiqueta Bug');
    expect(
      formatHistoryEntryMessage(
        entry(
          'labels',
          [{ id: 'l1', name: 'Bug', color: 'red' }],
          [{ id: 'l2', name: 'Docs', color: 'blue' }],
        ),
        i18n.t,
        'pt-BR',
      ),
    ).toBe('Ana atualizou as etiquetas (adicionou Docs; removeu Bug)');
    expect(
      formatHistoryEntryMessage(
        entry('attachment', null, { id: 'a1', fileName: 'spec.pdf' }),
        i18n.t,
        'pt-BR',
      ),
    ).toBe('Ana anexou spec.pdf');
    expect(
      formatHistoryEntryMessage(
        entry('attachment', { id: 'a1', fileName: 'spec.pdf' }, null),
        i18n.t,
        'pt-BR',
      ),
    ).toBe('Ana removeu o anexo spec.pdf');
  });

  it('formats status, priority, and dueDate entries in English', async () => {
    await i18n.changeLanguage('en');

    expect(
      formatHistoryEntryMessage(
        entry('status', { id: 's1', name: 'To do' }, { id: 's2', name: 'Done' }),
        i18n.t,
        'en',
      ),
    ).toBe('Ana changed status from To do to Done');
    expect(
      formatHistoryEntryMessage(entry('priority', 'LOW', 'HIGH'), i18n.t, 'en'),
    ).toBe('Ana changed priority from Low to High');
    expect(
      formatHistoryEntryMessage(entry('dueDate', null, '2026-12-20'), i18n.t, 'en'),
    ).toContain('Ana set due date to');
    expect(
      formatHistoryEntryMessage(entry('dueDate', '2026-12-20', null), i18n.t, 'en'),
    ).toContain('Ana removed due date');
  });
});
