/**
 * Gemini HUD — Reset time parsing utilities
 *
 * Handles both ISO 8601 timestamps and relative duration strings
 * returned by the loadCodeAssist quota API.
 */

export interface ResetTimeInfo {
  deltaMs: number;
  absolute?: Date;
  humanRelative: string;
  humanAbsolute?: string;
}

export function parseResetTime(raw: string, now = Date.now()): ResetTimeInfo | null {
  if (!raw || !raw.trim()) return null;

  // Try ISO 8601 / RFC 3339 timestamp
  const t = Date.parse(raw);
  if (!isNaN(t)) {
    const delta = t - now;
    return {
      deltaMs: delta,
      absolute: new Date(t),
      humanRelative: formatDuration(delta),
      humanAbsolute: formatClock(new Date(t), now),
    };
  }

  // Try relative duration: 3h20m, 2d5h, 45s, 12m, etc.
  const m = raw.trim().match(/^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (m && raw.trim().length > 0 && m[0] === raw.trim()) {
    const [, d, h, mi, s] = m;
    const ms = ((+(d ?? 0)) * 86400 + (+(h ?? 0)) * 3600 + (+(mi ?? 0)) * 60 + (+(s ?? 0))) * 1000;
    if (ms === 0) return null;
    const abs = new Date(now + ms);
    return {
      deltaMs: ms,
      absolute: abs,
      humanRelative: formatDuration(ms),
      humanAbsolute: formatClock(abs, now),
    };
  }

  return null;
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return '0s';
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const rm = totalMin % 60;
  if (h < 24) return rm > 0 ? `${h}h${rm}m` : `${h}h`;
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh > 0 ? `${d}d${rh}h` : `${d}d`;
}

export function formatClock(then: Date, now: number): string {
  const hh = String(then.getHours()).padStart(2, '0');
  const mm = String(then.getMinutes()).padStart(2, '0');
  const sameDay = new Date(now).toDateString() === then.toDateString();
  if (sameDay) return `${hh}:${mm}`;
  const mon = then.toLocaleString('en', { month: 'short' });
  return `${mon} ${then.getDate()} ${hh}:${mm}`;
}
