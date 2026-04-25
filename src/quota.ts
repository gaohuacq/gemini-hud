/**
 * Gemini CLI HUD — Quota & account management
 *
 * Reads OAuth credentials from ~/.gemini/oauth_creds.json,
 * refreshes tokens when expired, and fetches quota via loadCodeAssist API.
 */

import fs   from 'fs';
import path from 'path';
import http from 'http';
import https from 'https';
import { execSync } from 'child_process';
import { visibleLen } from './hud-utils.js';

const HOME = process.env['HOME'] || '';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface OAuthCredentials {
  access_token: string;
  refresh_token: string;
  expiry_date: number;
  token_type: string;
  scope?: string;
  id_token?: string;
}

export interface ModelQuota {
  name: string;
  displayName: string;
  percentage: number;       // 0-100, remaining quota
  resetTime?: string;
}

export interface QuotaInfo {
  tier: string;             // 'Free' | 'Pro' | 'Ultra' | 'unknown'
  account: string;          // email
  models: ModelQuota[];
}

// ─── OAuth credential reading ───────────────────────────────────────────────

const DEFAULT_CREDS_PATH = path.join(HOME, '.gemini', 'oauth_creds.json');
const DEFAULT_ACCOUNTS_PATH = path.join(HOME, '.gemini', 'google_accounts.json');

export function readOAuthToken(filePath: string = DEFAULT_CREDS_PATH): OAuthCredentials | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const json = JSON.parse(raw);
    if (!json.access_token || !json.refresh_token || typeof json.expiry_date !== 'number') {
      return null;
    }
    return json as OAuthCredentials;
  } catch {
    return null;
  }
}

export function isTokenExpired(expiryDate: number): boolean {
  return Date.now() >= expiryDate - 300_000; // 5-minute buffer
}

export function readActiveAccount(filePath: string = DEFAULT_ACCOUNTS_PATH): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const json = JSON.parse(raw);
    return typeof json.active === 'string' ? json.active : null;
  } catch {
    return null;
  }
}

// ─── Proxy detection ────────────────────────────────────────────────────────

interface ProxyConfig { host: string; port: number }

function detectProxy(): ProxyConfig | null {
  // 1. Check env vars
  const envProxy = process.env['HTTPS_PROXY'] || process.env['https_proxy'] ||
                   process.env['HTTP_PROXY']  || process.env['http_proxy']  ||
                   process.env['ALL_PROXY']   || process.env['all_proxy'];
  if (envProxy) {
    try {
      const url = new URL(envProxy.startsWith('http') ? envProxy : `http://${envProxy}`);
      return { host: url.hostname, port: parseInt(url.port, 10) || 7897 };
    } catch { /* ignore */ }
  }

  // 2. macOS: read system proxy via networksetup
  if (process.platform === 'darwin') {
    try {
      const out = execSync('networksetup -getsecurewebproxy Wi-Fi', {
        encoding: 'utf8', timeout: 2000, stdio: ['pipe', 'pipe', 'pipe'],
      });
      const enabled = /Enabled:\s*Yes/i.test(out);
      if (enabled) {
        const hostMatch = out.match(/Server:\s*(\S+)/);
        const portMatch = out.match(/Port:\s*(\d+)/);
        if (hostMatch && portMatch) {
          return { host: hostMatch[1], port: parseInt(portMatch[1], 10) };
        }
      }
    } catch { /* ignore */ }
  }

  return null;
}

/**
 * Get an https.Agent that tunnels through the system proxy.
 * Returns null if no proxy, meaning use direct connection.
 */
function getProxyAgent(hostname: string, port: number | string = 443): Promise<https.Agent | null> {
  const proxy = detectProxy();
  if (!proxy) return Promise.resolve(null);

  return new Promise((resolve) => {
    const connectReq = http.request({
      host: proxy.host,
      port: proxy.port,
      method: 'CONNECT',
      path: `${hostname}:${port}`,
      timeout: 5000,
    });

    connectReq.on('connect', (_res, socket) => {
      resolve(new https.Agent({ socket }));
    });
    connectReq.on('error', () => resolve(null));
    connectReq.on('timeout', () => { connectReq.destroy(); resolve(null); });
    connectReq.end();
  });
}

// ─── Token refresh ──────────────────────────────────────────────────────────

const CLIENT_ID = '539249604372-fir0ep2rrfq8skao3job0pfrqhb5ghlg.apps.googleusercontent.com';
// Gemini CLI is a public/installed-app OAuth client; no secret is required.
const CLIENT_SECRET = '';

export async function refreshAccessToken(creds: OAuthCredentials): Promise<OAuthCredentials | null> {
  const agent = await getProxyAgent('oauth2.googleapis.com');

  return new Promise((resolve) => {
    const body = new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      refresh_token: creds.refresh_token,
      grant_type: 'refresh_token',
    }).toString();

    const req = https.request(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body).toString(),
        },
        timeout: 5000,
        ...(agent ? { agent } : {}),
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 400) {
          resolve(null);
          return;
        }
        let data = '';
        res.on('data', (chunk: Buffer) => { data += chunk.toString(); });
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            if (!json.access_token) { resolve(null); return; }
            const updated: OAuthCredentials = {
              ...creds,
              access_token: json.access_token,
              expiry_date: Date.now() + (json.expires_in ?? 3600) * 1000,
              token_type: json.token_type ?? creds.token_type,
            };
            try {
              fs.writeFileSync(DEFAULT_CREDS_PATH, JSON.stringify(updated, null, 2), 'utf8');
            } catch { /* ignore write errors */ }
            resolve(updated);
          } catch {
            resolve(null);
          }
        });
      },
    );

    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.write(body);
    req.end();
  });
}

// ─── Quota fetching ─────────────────────────────────────────────────────────

const CODE_ASSIST_URL   = 'https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist';
const RETRIEVE_QUOTA_URL = 'https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota';

async function postJson(url: string, body: string, accessToken: string): Promise<Record<string, unknown> | null> {
  // Each call gets a fresh proxy agent to avoid reusing stale tunnel sockets
  const parsed = new URL(url);
  const agent = await getProxyAgent(parsed.hostname);
  return new Promise((resolve) => {
    const req = https.request(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body).toString(),
      },
      timeout: 8000,
      ...(agent ? { agent } : {}),
    }, (res) => {
      if (res.statusCode && res.statusCode >= 400) { resolve(null); return; }
      let data = '';
      res.on('data', (c: Buffer) => { data += c.toString(); });
      res.on('end', () => { try { resolve(JSON.parse(data)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.write(body);
    req.end();
  });
}

export async function fetchQuota(accessToken: string): Promise<QuotaInfo | null> {
  // Step 1: loadCodeAssist — get tier, account, projectId
  const assist = await postJson(CODE_ASSIST_URL, '{}', accessToken);
  if (!assist) return null;

  let tier = 'Free';
  const paidId = (assist['paidTier'] as Record<string, string> | undefined)?.['id'] ?? '';
  const currentId = (assist['currentTier'] as Record<string, string> | undefined)?.['id'] ?? '';
  const tierStr = (paidId || currentId).toLowerCase();
  if (tierStr.includes('ultra') || tierStr.includes('max')) tier = 'Ultra';
  else if (tierStr.includes('pro') || tierStr.includes('standard')) tier = 'Pro';
  else if (tierStr.includes('free')) tier = 'Free';

  const account = readActiveAccount() ?? 'unknown';
  const projectId = (assist['cloudaicompanionProject'] as string | undefined) ?? '';

  // Step 2: retrieveUserQuota — get per-model buckets (works for all tiers)
  const models: ModelQuota[] = [];
  if (projectId) {
    const quotaBody = JSON.stringify({ project: projectId });
    const quotaResp = await postJson(RETRIEVE_QUOTA_URL, quotaBody, accessToken);
    const buckets = (quotaResp?.['buckets'] as Array<Record<string, unknown>> | undefined) ?? [];
    for (const b of buckets) {
      const modelId = b['modelId'] as string | undefined;
      if (!modelId) continue;
      const frac = b['remainingFraction'] as number | undefined;
      const percentage = frac != null ? Math.max(0, Math.min(100, Math.round(frac * 100))) : 100;
      models.push({
        name: modelId,
        displayName: modelId,
        percentage,
        resetTime: b['resetTime'] as string | undefined,
      });
    }
  }

  return { tier, account, models };
}

// ─── Cached wrapper ─────────────────────────────────────────────────────────

const CACHE_TTL = 10 * 60 * 1000; // 10 minutes
let cachedQuota: QuotaInfo | null = null;
let lastFetchTime = 0;
let _inflightFetch: Promise<QuotaInfo | null> | null = null;

export function getQuotaWithCache(): Promise<QuotaInfo | null> {
  const now = Date.now();
  if (cachedQuota && now - lastFetchTime < CACHE_TTL) {
    return Promise.resolve(cachedQuota);
  }
  if (_inflightFetch) return _inflightFetch;
  _inflightFetch = _doFetch().finally(() => { _inflightFetch = null; });
  return _inflightFetch;
}

async function _doFetch(): Promise<QuotaInfo | null> {
  let creds = readOAuthToken();
  if (!creds) return cachedQuota;

  if (isTokenExpired(creds.expiry_date)) {
    creds = await refreshAccessToken(creds);
    if (!creds) return cachedQuota;
  }

  const info = await fetchQuota(creds.access_token);
  if (info) {
    cachedQuota = info;
    lastFetchTime = Date.now();
  }
  return cachedQuota;
}

// ─── Local-only account info (no API calls, no token refresh) ──────────

/**
 * Read account info from local files only — zero network requests.
 * This is the default behavior when quotaApi is false.
 * Returns account name from google_accounts.json and detects auth type
 * from environment variables / local config files.
 */
export function getLocalAccountInfo(): QuotaInfo | null {
  const account = readActiveAccount();
  if (!account) return null;

  // Try to detect tier from local files only (no API call)
  // If oauth_creds.json exists, user is using OAuth (likely Pro or Free)
  // If GOOGLE_API_KEY / GEMINI_API_KEY exists, user is using API key
  const creds = readOAuthToken();
  const tier = creds ? 'OAuth' : 'API';

  return { tier, account, models: [] };
}

// ─── Formatting ─────────────────────────────────────────────────────────────

export function formatQuotaModule(info: QuotaInfo): { ansi: string; width: number } {
  const dim = '\x1b[90m';
  const reset = '\x1b[0m';

  // Tier is now shown in the model module; quota module shows account only
  const username = info.account.includes('@')
    ? info.account.split('@')[0]
    : info.account;

  const ansi = `${dim}${username}${reset}`;
  return { ansi, width: visibleLen(ansi) };
}

// ─── Per-model colour map ────────────────────────────────────────────────────

const MODEL_LABEL_COLORS: Array<[string, string]> = [
  ['ultra',        '\x1b[95m'],  // bright magenta — ultra
  ['3-pro',        '\x1b[35m'],  // magenta
  ['2.5-pro',      '\x1b[35m'],  // magenta
  ['2.0-pro',      '\x1b[35m'],  // magenta
  ['1.5-pro',      '\x1b[35m'],  // magenta
  ['gemini-pro',   '\x1b[35m'],  // magenta (legacy)
  ['3-flash',      '\x1b[96m'],  // bright cyan
  ['2.5-flash',    '\x1b[96m'],  // bright cyan
  ['2.0-flash',    '\x1b[96m'],  // bright cyan
  ['1.5-flash',    '\x1b[34m'],  // blue
  ['gemini-flash', '\x1b[34m'],  // blue (legacy)
];

function modelLabelColor(name: string): string {
  const lower = name.toLowerCase();
  for (const [key, color] of MODEL_LABEL_COLORS) {
    if (lower.includes(key)) return color;
  }
  return '\x1b[37m'; // white — unknown
}

// ─── Multi-model quota progress bars ────────────────────────────────────────

/**
 * Returns one { ansi, width } entry per model.
 * Each is an atomic module handed to packModulesIntoLines, so narrow
 * terminals wrap them across lines automatically.
 */
export function formatModelQuotasModule(
  info: QuotaInfo,
  parseResetTimeFn: (raw: string, now?: number) => { humanRelative: string; humanAbsolute?: string; deltaMs: number } | null,
  opts?: { barWidth?: number },
): Array<{ ansi: string; width: number }> {
  // Unlimited accounts (Ultra/Code Assist) — API returns no model quotas
  if (!info.models || info.models.length === 0) {
    const tier = info.tier ?? '';
    const isUnlimited = tier === 'Ultra' || tier === 'OAuth' ||
      tier.toLowerCase().includes('ultra') || tier.toLowerCase().includes('standard');
    if (!isUnlimited) return [];
    const ansi = `\x1b[95m∞\x1b[0m \x1b[90munlimited quota\x1b[0m`;
    return [{ ansi, width: visibleLen(ansi) }];
  }

  const bw = opts?.barWidth ?? 8;
  const reset = '\x1b[0m';
  const dim = '\x1b[90m';

  return info.models.map(m => {
    // percentage = remaining quota (0-100); bar shows how much is USED
    const remaining = Math.max(0, Math.min(100, m.percentage)) / 100;
    const filled = Math.round((1 - remaining) * bw);

    // Layer A: per-model label colour
    const labelColor = modelLabelColor(m.displayName || m.name);
    const label = (m.displayName || m.name).replace(/^gemini-?/i, '');

    // Layer B: gradient fill green→yellow→red by bar position
    let bar = '';
    for (let i = 0; i < bw; i++) {
      if (i < filled) {
        const p = (i + 1) / bw;
        const c = p <= 0.5 ? '\x1b[32m' : p <= 0.75 ? '\x1b[33m' : '\x1b[31m';
        bar += c + '█';
      } else {
        bar += dim + '░';
      }
    }
    bar += reset;

    // Layer C: percentage number colour by remaining quota
    const pctColor = remaining >= 0.5 ? '\x1b[32m' : remaining >= 0.2 ? '\x1b[33m' : '\x1b[31m';
    const pct = `${pctColor}${Math.round(remaining * 100)}%${reset}`;

    // Reset time
    let timePart = '';
    if (m.resetTime) {
      const rt = parseResetTimeFn(m.resetTime);
      if (rt) {
        const timeColor = rt.deltaMs < 5 * 60_000 ? '\x1b[31m' : dim;
        timePart = ` ${timeColor}reset in ${rt.humanRelative}${reset}`;
      }
    }

    const ansi = `${labelColor}${label}${reset} ${bar} ${pct}${timePart}`;
    return { ansi, width: visibleLen(ansi) };
  });
}

// ─── Test helpers ───────────────────────────────────────────────────────────

export function _resetCache(): void {
  cachedQuota = null;
  lastFetchTime = 0;
  _inflightFetch = null;
}
