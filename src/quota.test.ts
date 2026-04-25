import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  readOAuthToken,
  isTokenExpired,
  readActiveAccount,
  formatQuotaModule,
  formatModelQuotasModule,
  _resetCache,
  type QuotaInfo,
} from './quota.js';
import { visibleLen } from './hud-utils.js';
import { parseResetTime } from './time-utils.js';

const HOME = process.env['HOME'] || '';

// ─── readOAuthToken ─────────────────────────────────────────────────────────

describe('readOAuthToken', () => {
  it('returns null for nonexistent file', () => {
    expect(readOAuthToken('/tmp/nonexistent_oauth_creds_test.json')).toBeNull();
  });

  it('returns credentials from real file if available', () => {
    const realPath = path.join(HOME, '.gemini', 'oauth_creds.json');
    if (!fs.existsSync(realPath)) return; // skip if not present
    const creds = readOAuthToken(realPath);
    expect(creds).not.toBeNull();
    expect(creds!.access_token).toBeDefined();
    expect(creds!.refresh_token).toBeDefined();
    expect(typeof creds!.expiry_date).toBe('number');
  });
});

// ─── isTokenExpired ─────────────────────────────────────────────────────────

describe('isTokenExpired', () => {
  it('returns true for past expiry', () => {
    expect(isTokenExpired(Date.now() - 60_000)).toBe(true);
  });

  it('returns false for future expiry', () => {
    expect(isTokenExpired(Date.now() + 600_000)).toBe(false);
  });

  it('returns true within 5-minute buffer', () => {
    // 4 minutes from now — within the 5-min buffer
    expect(isTokenExpired(Date.now() + 240_000)).toBe(true);
  });

  it('returns false just outside 5-minute buffer', () => {
    // 6 minutes from now — outside the 5-min buffer
    expect(isTokenExpired(Date.now() + 360_000)).toBe(false);
  });
});

// ─── readActiveAccount ──────────────────────────────────────────────────────

describe('readActiveAccount', () => {
  it('returns null for nonexistent file', () => {
    expect(readActiveAccount('/tmp/nonexistent_accounts_test.json')).toBeNull();
  });

  it('reads real file if available', () => {
    const realPath = path.join(HOME, '.gemini', 'google_accounts.json');
    if (!fs.existsSync(realPath)) return; // skip if not present
    const account = readActiveAccount(realPath);
    expect(account).not.toBeNull();
    expect(typeof account).toBe('string');
    expect(account!.length).toBeGreaterThan(0);
  });
});

// ─── formatQuotaModule ──────────────────────────────────────────────────────

describe('formatQuotaModule', () => {
  beforeEach(() => {
    _resetCache();
  });

  it('shows username only (tier moved to model module)', () => {
    const info: QuotaInfo = {
      tier: 'Free',
      account: 'user@example.com',
      models: [],
    };
    const mod = formatQuotaModule(info);
    expect(mod.ansi).toContain('user');
    expect(mod.ansi).not.toContain('@example.com');
    expect(mod.ansi).not.toContain('Free'); // tier not shown here
  });

  it('width matches visible length', () => {
    const info: QuotaInfo = {
      tier: 'Ultra',
      account: 'hello@world.com',
      models: [],
    };
    const mod = formatQuotaModule(info);
    expect(mod.width).toBe(visibleLen(mod.ansi));
  });

  it('handles email without @ sign gracefully', () => {
    const info: QuotaInfo = {
      tier: 'Free',
      account: 'noemail',
      models: [],
    };
    const mod = formatQuotaModule(info);
    expect(mod.ansi).toContain('noemail');
  });
});

// ─── formatModelQuotasModule ────────────────────────────────────────────────

describe('formatModelQuotasModule', () => {
  const noTime = (_raw: string) => null;

  it('empty models + Free tier → []', () => {
    const info: QuotaInfo = { tier: 'Free', account: 'user@example.com', models: [] };
    expect(formatModelQuotasModule(info, noTime)).toEqual([]);
  });

  it('empty models + Ultra tier → shows unlimited indicator', () => {
    const info: QuotaInfo = { tier: 'Ultra', account: 'user@example.com', models: [] };
    const mods = formatModelQuotasModule(info, noTime);
    expect(mods).toHaveLength(1);
    const visible = mods[0].ansi.replace(/\x1b\[[0-9;]*m/g, '');
    expect(visible).toContain('∞');
    expect(visible).toContain('unlimited');
  });

  it('empty models + OAuth tier → shows unlimited indicator', () => {
    const info: QuotaInfo = { tier: 'OAuth', account: 'user@example.com', models: [] };
    const mods = formatModelQuotasModule(info, noTime);
    expect(mods).toHaveLength(1);
  });

  it('returns one entry per model', () => {
    const info: QuotaInfo = {
      tier: 'Pro',
      account: 'user@example.com',
      models: [
        { name: 'gemini-3-pro', displayName: 'gemini-3-pro', percentage: 85 },
        { name: 'gemini-3-flash', displayName: 'gemini-3-flash', percentage: 62 },
      ],
    };
    const mods = formatModelQuotasModule(info, noTime);
    expect(mods).toHaveLength(2);
  });

  it('0% remaining (fully used) → all filled cells', () => {
    const info: QuotaInfo = {
      tier: 'Pro',
      account: 'a',
      models: [{ name: 'gemini-3-pro', displayName: 'gemini-3-pro', percentage: 0 }],
    };
    const [mod] = formatModelQuotasModule(info, noTime, { barWidth: 4 });
    const visible = mod.ansi.replace(/\x1b\[[0-9;]*m/g, '');
    const barChars = visible.match(/[█░]/g) ?? [];
    expect(barChars.filter(c => c === '█')).toHaveLength(4);
    expect(barChars.filter(c => c === '░')).toHaveLength(0);
  });

  it('100% remaining (nothing used) → all empty cells', () => {
    const info: QuotaInfo = {
      tier: 'Free',
      account: 'a',
      models: [{ name: 'gemini-3-flash', displayName: 'gemini-3-flash', percentage: 100 }],
    };
    const [mod] = formatModelQuotasModule(info, noTime, { barWidth: 4 });
    const visible = mod.ansi.replace(/\x1b\[[0-9;]*m/g, '');
    const barChars = visible.match(/[█░]/g) ?? [];
    expect(barChars.filter(c => c === '░')).toHaveLength(4);
    expect(barChars.filter(c => c === '█')).toHaveLength(0);
  });

  it('50% remaining → half filled', () => {
    const info: QuotaInfo = {
      tier: 'Pro',
      account: 'a',
      models: [{ name: 'gemini-3-pro', displayName: 'gemini-3-pro', percentage: 50 }],
    };
    const [mod] = formatModelQuotasModule(info, noTime, { barWidth: 8 });
    const visible = mod.ansi.replace(/\x1b\[[0-9;]*m/g, '');
    const barChars = visible.match(/[█░]/g) ?? [];
    expect(barChars.filter(c => c === '█')).toHaveLength(4);
    expect(barChars.filter(c => c === '░')).toHaveLength(4);
  });

  it('contains percentage number in visible text', () => {
    const info: QuotaInfo = {
      tier: 'Pro',
      account: 'a',
      models: [{ name: 'gemini-3-pro', displayName: 'gemini-3-pro', percentage: 75 }],
    };
    const [mod] = formatModelQuotasModule(info, noTime);
    const visible = mod.ansi.replace(/\x1b\[[0-9;]*m/g, '');
    expect(visible).toContain('75%');
  });

  it('reset time shown when parseResetTimeFn returns data', () => {
    const info: QuotaInfo = {
      tier: 'Pro',
      account: 'a',
      models: [{ name: 'gemini-3-pro', displayName: 'gemini-3-pro', percentage: 85, resetTime: '3h20m' }],
    };
    const [mod] = formatModelQuotasModule(info, parseResetTime);
    const visible = mod.ansi.replace(/\x1b\[[0-9;]*m/g, '');
    expect(visible).toContain('reset in');
    expect(visible).toContain('3h20m');
  });

  it('reset time < 5m → visible text still present (red color applied)', () => {
    const info: QuotaInfo = {
      tier: 'Pro',
      account: 'a',
      models: [{ name: 'gemini-3-pro', displayName: 'gemini-3-pro', percentage: 85, resetTime: '2m' }],
    };
    const [mod] = formatModelQuotasModule(info, parseResetTime);
    const visible = mod.ansi.replace(/\x1b\[[0-9;]*m/g, '');
    expect(visible).toContain('reset in');
    expect(visible).toContain('2m');
    // Red escape should appear for near-expiry
    expect(mod.ansi).toContain('\x1b[31m');
  });

  it('width equals visibleLen(ansi)', () => {
    const info: QuotaInfo = {
      tier: 'Pro',
      account: 'a',
      models: [
        { name: 'gemini-3-pro', displayName: 'gemini-3-pro', percentage: 40 },
        { name: 'gemini-3-flash', displayName: 'gemini-3-flash', percentage: 90 },
      ],
    };
    const mods = formatModelQuotasModule(info, noTime);
    for (const mod of mods) {
      expect(mod.width).toBe(visibleLen(mod.ansi));
    }
  });

  it('pro model label uses magenta \\x1b[35m', () => {
    const info: QuotaInfo = {
      tier: 'Pro',
      account: 'a',
      models: [{ name: 'gemini-3-pro', displayName: 'gemini-3-pro', percentage: 80 }],
    };
    const [mod] = formatModelQuotasModule(info, noTime);
    expect(mod.ansi).toContain('\x1b[35m');
  });

  it('flash model label uses bright cyan \\x1b[96m', () => {
    const info: QuotaInfo = {
      tier: 'Pro',
      account: 'a',
      models: [{ name: 'gemini-3-flash', displayName: 'gemini-3-flash', percentage: 80 }],
    };
    const [mod] = formatModelQuotasModule(info, noTime);
    expect(mod.ansi).toContain('\x1b[96m');
  });
});
