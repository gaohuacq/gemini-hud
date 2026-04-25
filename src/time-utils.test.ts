import { describe, it, expect } from 'vitest';
import { parseResetTime, formatDuration, formatClock } from './time-utils.js';

const NOW = new Date('2026-04-25T10:00:00Z').getTime();

describe('formatDuration', () => {
  it('0 or negative → 0s', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(-5000)).toBe('0s');
  });
  it('seconds', () => expect(formatDuration(45_000)).toBe('45s'));
  it('minutes only', () => expect(formatDuration(12 * 60_000)).toBe('12m'));
  it('hours only', () => expect(formatDuration(3 * 3600_000)).toBe('3h'));
  it('hours + minutes', () => expect(formatDuration((3 * 60 + 20) * 60_000)).toBe('3h20m'));
  it('days only', () => expect(formatDuration(2 * 86400_000)).toBe('2d'));
  it('days + hours', () => expect(formatDuration((2 * 24 + 5) * 3600_000)).toBe('2d5h'));
});

describe('formatClock', () => {
  it('same day → HH:MM', () => {
    // Build dates using local time so timezone doesn't matter
    const base = new Date();
    const then = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 18, 45, 0);
    const result = formatClock(then, base.getTime());
    expect(result).toMatch(/^\d{2}:\d{2}$/);
  });
  it('next day → Mon D HH:MM', () => {
    const base = new Date();
    const then = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1, 9, 15, 0);
    const result = formatClock(then, base.getTime());
    expect(result).toMatch(/[A-Z][a-z]{2}/); // month abbreviation
    expect(result).not.toMatch(/^\d{2}:\d{2}$/); // NOT just HH:MM
  });
});

describe('parseResetTime — ISO 8601', () => {
  it('parses future ISO timestamp', () => {
    const iso = new Date(NOW + 3 * 3600_000 + 20 * 60_000).toISOString();
    const r = parseResetTime(iso, NOW);
    expect(r).not.toBeNull();
    expect(r!.humanRelative).toBe('3h20m');
    expect(r!.humanAbsolute).toBeDefined();
    expect(r!.absolute).toBeInstanceOf(Date);
    expect(r!.deltaMs).toBeCloseTo(3 * 3600_000 + 20 * 60_000, -2);
  });

  it('past timestamp → 0s', () => {
    const iso = new Date(NOW - 60_000).toISOString();
    const r = parseResetTime(iso, NOW);
    expect(r).not.toBeNull();
    expect(r!.humanRelative).toBe('0s');
  });
});

describe('parseResetTime — relative strings', () => {
  it('3h20m', () => {
    const r = parseResetTime('3h20m', NOW);
    expect(r).not.toBeNull();
    expect(r!.humanRelative).toBe('3h20m');
    expect(r!.deltaMs).toBe((3 * 60 + 20) * 60_000);
  });
  it('12m', () => {
    const r = parseResetTime('12m', NOW);
    expect(r!.humanRelative).toBe('12m');
  });
  it('45s', () => {
    const r = parseResetTime('45s', NOW);
    expect(r!.humanRelative).toBe('45s');
  });
  it('2d5h', () => {
    const r = parseResetTime('2d5h', NOW);
    expect(r!.humanRelative).toBe('2d5h');
  });
  it('populates absolute', () => {
    const r = parseResetTime('1h', NOW);
    expect(r!.absolute).toBeInstanceOf(Date);
    expect(r!.humanAbsolute).toBeDefined();
  });
});

describe('parseResetTime — edge cases', () => {
  it('empty string → null', () => expect(parseResetTime('', NOW)).toBeNull());
  it('garbage → null', () => expect(parseResetTime('N/A', NOW)).toBeNull());
  it('undefined-like → null', () => expect(parseResetTime('  ', NOW)).toBeNull());
});
