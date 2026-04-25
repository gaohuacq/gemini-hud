/**
 * Gemini CLI HUD — Configuration
 *
 * Reads user config from ~/.gemini/hud.json.
 * All fields are optional — missing fields use defaults.
 */

import fs from 'fs';
import path from 'path';

// ─── Types ──────────────────────────────────────────────────────────────────

export type ModuleName =
  | 'model'
  | 'meta'
  | 'skill'
  | 'context'
  | 'tools'
  | 'cost'
  | 'session'
  | 'git'
  | 'memory'
  | 'quota'
  | 'task'
  | 'quotas';

export type Preset = 'full' | 'essential' | 'minimal';

export interface HudDisplay {
  showModel: boolean;
  showAuth: boolean;
  showContext: boolean;
  showTokenRate: boolean;
  showTools: boolean;
  showCost: boolean;
  showSkill: boolean;
  showSession: boolean;
  showMeta: boolean;
  showGit: boolean;
  showMemory: boolean;
  showQuota: boolean;
  showTask: boolean;
  showQuotas: boolean;
}

export interface HudConfig {
  modules: ModuleName[];
  display: HudDisplay;
  preset: Preset;
  language: 'en' | 'zh';
  /**
   * Enable quota API calls (loadCodeAssist) to fetch precise subscription tier.
   *
   * When false (default): only reads local files (~/.gemini/google_accounts.json)
   * for account name. No network requests, no token refresh, no authorization popups.
   *
   * When true: uses existing OAuth credentials to call Google's API for tier info
   * (Pro/Free/Ultra). This reuses Gemini CLI's own credentials — HUD never triggers
   * new authorization flows.
   */
  quotaApi: boolean;
}

// ─── Presets ────────────────────────────────────────────────────────────────

const PRESET_MODULES: Record<Preset, ModuleName[]> = {
  full:      ['model', 'git', 'meta', 'skill', 'context', 'tools', 'cost', 'memory', 'task', 'quotas', 'session'],
  essential: ['model', 'git', 'context', 'tools', 'task', 'session'],
  minimal:   ['model', 'context', 'session'],
};

const PRESET_DISPLAY: Record<Preset, HudDisplay> = {
  full: {
    showModel: true,
    showAuth: true,
    showContext: true,
    showTokenRate: true,
    showTools: true,
    showCost: true,
    showSkill: true,
    showSession: true,
    showMeta: true,
    showGit: true,
    showMemory: true,
    showQuota: true,
    showTask: true,
    showQuotas: true,
  },
  essential: {
    showModel: true,
    showAuth: true,
    showContext: true,
    showTokenRate: false,
    showTools: true,
    showCost: false,
    showSkill: false,
    showSession: true,
    showMeta: false,
    showGit: true,
    showMemory: false,
    showQuota: false,
    showTask: true,
    showQuotas: false,
  },
  minimal: {
    showModel: true,
    showAuth: false,
    showContext: true,
    showTokenRate: false,
    showTools: false,
    showCost: false,
    showSkill: false,
    showSession: true,
    showMeta: false,
    showGit: false,
    showMemory: false,
    showQuota: false,
    showTask: false,
    showQuotas: false,
  },
};

// ─── Defaults ───────────────────────────────────────────────────────────────

export const DEFAULT_CONFIG: HudConfig = {
  modules: PRESET_MODULES.full,
  display: PRESET_DISPLAY.full,
  preset: 'full',
  language: 'en',
  quotaApi: true,
};

// ─── Validation helpers ─────────────────────────────────────────────────────

const VALID_MODULES: Set<string> = new Set([
  'model', 'meta', 'skill', 'context', 'tools', 'cost', 'session', 'git', 'memory', 'quota', 'task', 'quotas',
]);

const VALID_PRESETS: Set<string> = new Set(['full', 'essential', 'minimal']);

function isValidModule(m: unknown): m is ModuleName {
  return typeof m === 'string' && VALID_MODULES.has(m);
}

// ─── Config loading ─────────────────────────────────────────────────────────

export function getConfigPath(): string {
  const home = process.env['HOME'] || '';
  return path.join(home, '.gemini', 'hud.json');
}

export function loadConfig(): HudConfig {
  const configPath = getConfigPath();

  let raw: Record<string, unknown> = {};
  try {
    if (fs.existsSync(configPath)) {
      const text = fs.readFileSync(configPath, 'utf8')
        .replace(/^\s*\/\/.*$/gm, '');  // strip // comments for user convenience
      raw = JSON.parse(text);
    }
  } catch {
    return { ...DEFAULT_CONFIG };
  }

  // Start with defaults
  const config: HudConfig = { ...DEFAULT_CONFIG };

  // Apply preset first (provides base modules and display)
  if (typeof raw['preset'] === 'string' && VALID_PRESETS.has(raw['preset'])) {
    const preset = raw['preset'] as Preset;
    config.preset = preset;
    config.modules = [...PRESET_MODULES[preset]];
    config.display = { ...PRESET_DISPLAY[preset] };
  }

  // Override modules if explicitly provided
  if (Array.isArray(raw['modules'])) {
    const validModules = (raw['modules'] as unknown[]).filter(isValidModule);
    if (validModules.length > 0) {
      config.modules = validModules;
    }
  }

  // Override individual display flags
  if (raw['display'] && typeof raw['display'] === 'object') {
    const d = raw['display'] as Record<string, unknown>;
    for (const key of Object.keys(config.display)) {
      if (typeof d[key] === 'boolean') {
        (config.display as unknown as Record<string, boolean>)[key] = d[key] as boolean;
      }
    }
  }

  // Language
  if (raw['language'] === 'en' || raw['language'] === 'zh') {
    config.language = raw['language'];
  }

  // Quota API opt-in (default: false — no network requests)
  if (typeof raw['quotaApi'] === 'boolean') {
    config.quotaApi = raw['quotaApi'];
  }

  return config;
}
