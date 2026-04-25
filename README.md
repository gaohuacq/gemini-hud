# gemini-hud

*[English](README.md) | [简体中文](README.zh-CN.md)*

A real-time, bottom-sticky heads-up display (HUD) for [Gemini CLI](https://github.com/google/gemini-cli), forked and extended from [yideng-xl/gemini-cli-hud](https://github.com/yideng-xl/gemini-cli-hud).

```
───────────────────────────────────── gemini-hud ─────────────────────────────────────
 gemini-2.5-pro Ultra mickyliuyi │ git:(main) │ 2 GEMINI.md 1 ext │ Ctx: ██░░░░░░ 23%
 ✓ Read ×8 │ ✓ Bash ×3 │ ↑238K ↓12K $0.019 │ Mem: 72% │ Session: 8m42s
 Flash Lite █████░░░ 35% reset in 5h39m │ Flash ░░░░░░░░ 97% reset in 22h33m
 Pro █░░░░░░░ 89% reset in 7h23m
```

## What's different from upstream

This project is forked from [yideng-xl/gemini-cli-hud](https://github.com/yideng-xl/gemini-cli-hud) with the following additions:

| Feature | Description |
|---|---|
| **Per-model quota bars** | Three progress bars at the bottom (Flash Lite / Flash / Pro) sourced from Google's `retrieveUserQuota` API, showing remaining request quota for each model type |
| **Gradient bar colors** | Each bar uses a green→yellow→red gradient per cell based on usage level, not a single flat color |
| **Per-model label colors** | Flash = bright cyan, Pro = magenta, Flash Lite = blue — visually distinct at a glance |
| **Reset countdown** | Each bar shows `reset in Xh Xm` derived from the ISO timestamp returned by the API |
| **BeforeAgent / BeforeModel hooks** | HUD renders the moment the user presses Enter, without waiting for the model to respond |

## Installation

```bash
git clone <this-repo>
cd gemini-hud
pnpm install
pnpm run build
bash install.sh
```

Restart Gemini CLI — the HUD activates automatically.

## Configuration

Edit `~/.gemini/hud.json` (all fields optional; changes take effect on the next hook event, no restart needed):

```json
{
  "preset": "full",
  "modules": ["model", "git", "meta", "skill", "context", "tools", "cost", "memory", "task", "quotas", "session"],
  "display": {
    "showModel": true,
    "showAuth": true,
    "showContext": true,
    "showTokenRate": true,
    "showTools": true,
    "showCost": true,
    "showGit": true,
    "showMemory": true,
    "showTask": true,
    "showQuotas": true
  },
  "quotaApi": true,
  "language": "en"
}
```

When `quotaApi: true`, the HUD reuses existing OAuth credentials (`~/.gemini/oauth_creds.json`) to call Google's API — it never triggers a new authorization flow. Set to `false` to disable network requests; the `quotas` module will silently hide itself.

### Presets

| Preset | Modules |
|---|---|
| `full` (default) | All modules, including quotas |
| `essential` | model / git / context / tools / task / session |
| `minimal` | model / context / session |

## Development

```bash
pnpm run build    # Compile TypeScript → dist/
pnpm test         # Run vitest (177 tests)
bash install.sh   # Deploy to ~/.gemini/extensions/gemini-hud/
```

Log file: `/tmp/gemini-hud.log`

## Credits

- Core architecture, rendering engine, and all upstream features (context / tools / cost / git / memory / session / star-prompt, etc.) are from [yideng-xl/gemini-cli-hud](https://github.com/yideng-xl/gemini-cli-hud) (MIT License)
- This fork adds the `quotas` module and `time-utils` helper on top; all other code stays in sync with upstream
