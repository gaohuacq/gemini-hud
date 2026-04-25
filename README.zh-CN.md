# gemini-hud

*[English](README.md) | [简体中文](README.zh-CN.md)*

为 [Gemini CLI](https://github.com/google/gemini-cli) 打造的实时底部悬浮状态栏（HUD），基于 [yideng-xl/gemini-cli-hud](https://github.com/yideng-xl/gemini-cli-hud) 改造扩展。

```
───────────────────────────────────── gemini-hud ─────────────────────────────────────
 gemini-2.5-pro Ultra mickyliuyi │ git:(main) │ 2 GEMINI.md 1 ext │ Ctx: ██░░░░░░ 23%
 ✓ Read ×8 │ ✓ Bash ×3 │ ↑238K ↓12K $0.019 │ Mem: 72% │ Session: 8m42s
 Flash Lite █████░░░ 35% reset in 5h39m │ Flash ░░░░░░░░ 97% reset in 22h33m
 Pro █░░░░░░░ 89% reset in 7h23m
```

## 与上游的区别

本项目基于 [yideng-xl/gemini-cli-hud](https://github.com/yideng-xl/gemini-cli-hud) 改造，在其基础上新增：

| 功能 | 说明 |
|---|---|
| **多模型配额进度条** | 底部新增 Flash Lite / Flash / Pro 三条进度条，数据来自 Google `retrieveUserQuota` API，实时反映每种模型的剩余请求配额 |
| **渐变进度条颜色** | 每条进度条内部按使用量逐格渐变（绿→黄→红），而非整条同色 |
| **按模型类型着色** | Flash = 亮青，Pro = 品红，Flash Lite = 蓝，视觉上一眼区分 |
| **重置倒计时** | 每条旁显示 `reset in Xh Xm`，来自 API 返回的 ISO 时间戳 |
| **BeforeAgent / BeforeModel hook** | 用户按下 Enter 瞬间即触发 HUD 渲染，不必等模型响应 |

## 安装

```bash
git clone <this-repo>
cd gemini-hud
pnpm install
pnpm run build
bash install.sh
```

重启 Gemini CLI 后 HUD 自动激活。

## 配置

编辑 `~/.gemini/hud.json`（所有字段可选，改动立即生效，无需重启）：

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
  "language": "zh"
}
```

`quotaApi: true` 时使用本机已有的 OAuth 凭据（`~/.gemini/oauth_creds.json`）调用 Google API，不会触发新的授权流程。设为 `false` 则不发请求，`quotas` 模块自动隐藏。

### Preset

| Preset | 包含模块 |
|---|---|
| `full`（默认）| 全部，含 quotas |
| `essential` | model / git / context / tools / task / session |
| `minimal` | model / context / session |

## 开发

```bash
pnpm run build    # 编译 TypeScript → dist/
pnpm test         # 运行 vitest（177 个测试）
bash install.sh   # 部署到 ~/.gemini/extensions/gemini-hud/
```

日志：`/tmp/gemini-hud.log`

## 致谢

- 核心架构、渲染引擎及所有上游功能（context / tools / cost / git / memory / session / star-prompt 等）来自 [yideng-xl/gemini-cli-hud](https://github.com/yideng-xl/gemini-cli-hud)（MIT License）
- 本项目在此基础上新增了 `quotas` 模块与 `time-utils` 工具，其余代码保持与上游同步
