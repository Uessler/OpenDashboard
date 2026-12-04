import { describe, expect, it } from 'vitest';
import { formatFileSize } from './formatFileSize';

describe('formatFileSize', () => {
  it('formats bytes, KB, MB, and GB using Intl localized units', () => {
    expect(formatFileSize(512, 'en')).toMatch(/512\s*(byte|B)/i);
    expect(formatFileSize(1536, 'en')).toMatch(/1\.5\s*kB/i);
    expect(formatFileSize(1536, 'pt-BR')).toMatch(/1,5\s*kB/i);
    expect(formatFileSize(25 * 1024 * 1024, 'en')).toMatch(/25\s*MB/i);
    expect(formatFileSize(2 * 1024 * 1024 * 1024, 'en')).toMatch(/2\s*GB/i);
  });

  it('handles negative or non-finite values safely', () => {
    expect(formatFileSize(-10, 'en')).toMatch(/0\s*(byte|B)/i);
    expect(formatFileSize(Number.NaN, 'en')).toMatch(/0\s*(byte|B)/i);
  });
});
