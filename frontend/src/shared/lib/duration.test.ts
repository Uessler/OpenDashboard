import { describe, expect, it } from 'vitest';
import { formatDuration, parseDuration, parseDurationDetailed } from './duration';

describe('duration parser and formatter', () => {
  it.each([
    ['1h 30m', 90],
    ['1h30m', 90],
    ['1h30', 90],
    ['90m', 90],
    ['90min', 90],
    ['2h', 120],
    ['1,5h', 90],
    ['1.5h', 90],
    ['1:30', 90],
    ['  1H   30M  ', 90],
    ['0:45', 45],
    ['0h 15m', 15],
    ['1m', 1],
    ['24h', 1440],
    ['1440m', 1440],
    ['0.5h', 30],
    ['0,25h', 15],
    ['0.02h', 1], // rounds 1.2 min to 1 min
  ])('parses "%s" as %i minutes', (input, expected) => {
    expect(parseDuration(input)).toBe(expected);
    expect(parseDurationDetailed(input)).toEqual({ minutes: expected, error: null });
  });

  it.each(['90', '2', '1.5', '1,5', ' 45 '])(
    'rejects unitless number "%s" with missing_unit error',
    (input) => {
      expect(parseDuration(input)).toBeNull();
      expect(parseDurationDetailed(input)).toEqual({
        minutes: null,
        error: 'missing_unit',
      });
    },
  );

  it.each(['0m', '0h', '0:00', '25h', '1441m', '24h 1m', '-30m', '-1h', '0.005h'])(
    'rejects out-of-range duration "%s" with out_of_range error',
    (input) => {
      expect(parseDuration(input)).toBeNull();
      expect(parseDurationDetailed(input)).toEqual({
        minutes: null,
        error: 'out_of_range',
      });
    },
  );

  it.each(['abc', '1:60', '1:99', 'h', 'm', '1h 30x'])(
    'rejects malformed duration "%s" with invalid_format error',
    (input) => {
      expect(parseDuration(input)).toBeNull();
      expect(parseDurationDetailed(input)).toEqual({
        minutes: null,
        error: 'invalid_format',
      });
    },
  );

  it('returns empty error for blank strings', () => {
    expect(parseDurationDetailed('')).toEqual({ minutes: null, error: 'empty' });
    expect(parseDurationDetailed('   ')).toEqual({ minutes: null, error: 'empty' });
  });

  it.each([
    [0, '0m'],
    [-10, '0m'],
    [1, '1m'],
    [45, '45m'],
    [60, '1h'],
    [120, '2h'],
    [90, '1h 30m'],
    [330, '5h 30m'],
    [1440, '24h'],
  ])('formats %i minutes as "%s"', (minutes, expected) => {
    expect(formatDuration(minutes)).toBe(expected);
  });
});
