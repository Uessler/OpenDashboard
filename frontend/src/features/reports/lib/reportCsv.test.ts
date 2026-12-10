import { describe, expect, it } from 'vitest';
import type { TimeReportByTask } from '../api/reportsApi';
import {
  buildTimeReportCsv,
  buildTimeReportCsvFilename,
  formatCsvHours,
  sanitizeCsvCell,
} from './reportCsv';

const PT_HEADERS = {
  taskNumber: 'Tarefa nº',
  title: 'Título',
  board: 'Quadro',
  person: 'Pessoa',
  lastWorkedOn: 'Último dia',
  hours: 'Horas',
  minutes: 'Minutos',
};

const EN_HEADERS = {
  taskNumber: 'Task #',
  title: 'Title',
  board: 'Board',
  person: 'Person',
  lastWorkedOn: 'Last day',
  hours: 'Hours',
  minutes: 'Minutes',
};

const SAMPLE_ROW: TimeReportByTask = {
  taskId: 't1',
  taskNumber: 12,
  taskTitle: 'Corrigir "relatório"; urgente',
  parentNumber: null,
  boardId: 'b1',
  boardName: 'Sprint 8',
  user: { id: 'u1', name: 'Ana Silva', avatarUrl: null },
  minutes: 90,
  lastWorkedOn: '2026-12-10',
};

describe('reportCsv', () => {
  it('generates UTF-8 BOM CSV with semicolon and comma decimal in pt-BR', () => {
    const csv = buildTimeReportCsv([SAMPLE_ROW], PT_HEADERS, 'pt-BR');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('Tarefa nº;Título;Quadro;Pessoa;Último dia;Horas;Minutos');
    expect(lines[1]).toBe(
      '12;"Corrigir ""relatório""; urgente";Sprint 8;Ana Silva;2026-12-10;1,50;90',
    );
  });

  it('generates comma-separated CSV with dot decimal in en', () => {
    const csv = buildTimeReportCsv(
      [{ ...SAMPLE_ROW, taskTitle: 'Fix report, urgent' }],
      EN_HEADERS,
      'en',
    );
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('Task #,Title,Board,Person,Last day,Hours,Minutes');
    expect(lines[1]).toBe(
      '12,"Fix report, urgent",Sprint 8,Ana Silva,2026-12-10,1.50,90',
    );
  });

  it('guards against formula injection for =, +, -, @, tab, and CR prefixes and after internal delimiters', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)', ';')).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvCell('  =SUM(A1:A2)', ';')).toBe("'  =SUM(A1:A2)");
    expect(sanitizeCsvCell('+1+1', ',')).toBe("'+1+1");
    expect(sanitizeCsvCell('-cmd|"/c calc"', ';')).toBe('"\'-cmd|""/c calc"""');
    expect(sanitizeCsvCell('@HYPERLINK("x")', ',')).toBe('"\'@HYPERLINK(""x"")"');
    expect(sanitizeCsvCell('\t123', ';')).toBe("'\t123");
    expect(sanitizeCsvCell('\r123', ';')).toBe('"\'\r123"');

    // Neutralizes formula triggers after ; , tab or newline inside text (ignoring spaces)
    expect(sanitizeCsvCell('a;=1+1', ',')).toBe("a;'=1+1");
    expect(sanitizeCsvCell('a;=1+1', ';')).toBe('"a;\'=1+1"');
    expect(sanitizeCsvCell('a;  +2', ';')).toBe('"a;  \'+2"');
    expect(sanitizeCsvCell('x,@cmd', ';')).toBe("x,'@cmd");
    expect(sanitizeCsvCell('linha1\n-1+1', ';')).toBe('"linha1\n\'-1+1"');
    expect(sanitizeCsvCell('texto normal; legivel', ';')).toBe('"texto normal; legivel"');

    // Numeric cells are not prefixed
    expect(sanitizeCsvCell('-5', ';', false)).toBe('-5');
  });

  it('formats decimal hours according to locale', () => {
    expect(formatCsvHours(90, 'pt-BR')).toBe('1,50');
    expect(formatCsvHours(45, 'pt-BR')).toBe('0,75');
    expect(formatCsvHours(90, 'en')).toBe('1.50');
  });

  it('builds sanitized filename tempo-<team>-<from>-<to>.csv', () => {
    expect(
      buildTimeReportCsvFilename('Produto & Design', '2026-12-01', '2026-12-31'),
    ).toBe('tempo-produto-design-2026-12-01-2026-12-31.csv');
    expect(
      buildTimeReportCsvFilename('Engenharia Avançada', '2026-01-01', '2026-01-31'),
    ).toBe('tempo-engenharia-avancada-2026-01-01-2026-01-31.csv');
  });
});
