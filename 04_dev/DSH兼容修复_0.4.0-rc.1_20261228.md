# design-trim · DSH 0.4.0-rc.1 兼容性更新（0.2.7）

日期：2026-12-28　｜　来源：用户反馈「DSH 已更新，此插件与当前 DSH 版本不兼容」　｜　类型：manifest 兼容修复

## 现象与根因

- 当前运行版本：`cordis_inspect` host `Runtime.getVersion` = **0.4.0-rc.1**（`@deepseek-ai/dsh*` 包均为 0.4.0-rc.1）。
- `plugin_manager list_bundles` 中 `dsh-design-trim` 0.2.6 的 `error.code` = `incompatible-version`：
  - `requirements.engines.dsh` = `^0.3.0-rc.1`，`runtimeVersion` = `0.4.0-rc.1` → 不匹配，`rows: []`（整个 bundle 被跳过，插件 UI / 技能 / 命令 / 工具都不加载）。
- `dsh-version.md` 规则：有 `engines.dsh` 时只由它决定加载资格，必须用运行版本作下界并原样带 prerelease 后缀。
- 按升级指南从 `0.3.0-rc.4` 逐段查到 `0.4.0-rc.1`：读了 10 篇关键词命中的 guide（agent-request-finish-event、session-directory-readers、tool-registry-selector、cordis-associate-colon、cordis-event-options、workspace-client-environments、cordis-std-timer、explicit-hostid-workspace-files、transcript-width-variables、llm-type-map-declarations），逐项判定**都不涉及本插件**（插件用的 `ctx.skills.registerProvider` / `ctx.commands.register` / `ctx.tools.register` / `ctx.on('session/event')` / `conn.fetch.register` / `ctx.slots.register` / `ctx.layout.selectPanel` 均无需修改）。
- 结论：**stale declaration，只改声明，不改业务代码。**

## 改动（04_dev/package.json + README.md）

- `version`：`0.2.6` → **`0.2.7`**
- `engines.dsh`：`^0.3.0-rc.1` → **`^0.4.0-rc.1`**
- `peerDependencies`：`@deepseek-ai/dsh-skill`、`@deepseek-ai/dsh-commands`、`@deepseek-ai/dsh-llm` → `^0.4.0-rc.1`；`@deepseek-ai/cordis` `~4.1.0` → `~4.3.0`（profile 实装 4.3.0）
- `README.md`：DSH 要求 → `^0.4.0-rc.1`
- `selftest/selftest-results.json`：追加 `dsh_compat_0_4_0_rc_1` 记录

## 自测

- `node --check index.js`、`node --check client.js`：通过
- `package.json` JSON 解析通过；`npm pack --dry-run` → 14 files（文件清单不变）
- semver 验证：`0.4.0-rc.1` satisfies `^0.4.0-rc.1` → true；`0.5.0` → false
- 未改 `index.js` / `client.js` / `assets` / `locale`（无源码行为变更）
- 真机复测待部署：profile 目前装的还是 registry 0.2.6（`incompatible-version` 是旧清单），需发布 0.2.7 后把 profile 依赖升到 `^0.2.7`，再确认 `list_bundles` 的 error 消失、插件行和 UI 回来。

## 交付部署

- 04_dev → npm publish 0.2.7（先 `npm pack --dry-run` 核对 14 files）
- profile：`dsh-design-trim` 依赖 `^0.2.6` → `^0.2.7`，`pnpm install`，确认 `plugin_manager list_bundles` 无 `incompatible-version`
- 验收：`plugin_manager list_bundles` 的 dsh-design-trim 无 error；界面出现 `/design-trim` 命令与优化对比页入口（上一版功能回归）
