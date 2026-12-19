# dsh-design-trim

> 用途：dsh-design-trim 插件说明：它解决什么问题、如何安装与使用
> 读者：所有角色
> 何时读：首次了解、安装或使用本插件时
> 更新：覆盖

> 「删繁」是 DSH（DeepSeek Harness）插件：把页面里只给评审者、实现者看的说明文字删掉，只留最终使用者要看的文案。提供 design-trim 技能、`/design-trim` 斜杠命令与优化对比页。

**核心判据**：这句话是给**最终使用者（操作者）**看的，还是给**评审者 / 实现者**看的？后者一律处理（删 / 缩 / 挪 / 留 / 修根因）。

## 它解决什么

AI 生成的页面原型常堆满「给评审看、给实现看」的内容：原型元信息、说明小字、系统身份、功能特性罗列、草稿态、页尾填充语…… 这个技能提供一套逐条自检清单，把这些删掉，同时**不误伤**可访问性、错误提示、危险后果、格式约束等操作者真正需要的信息。

## 要求

- DSH：`^0.3.0-rc.1`
- 依赖（peerDependencies）：`@deepseek-ai/dsh-skill`、`@deepseek-ai/dsh-commands`、`@deepseek-ai/dsh-llm`、`@deepseek-ai/cordis`

## 安装

作为本地插件：把本目录放到 `~/.dsh/local-plugins/dsh-plugin-design-trim`，在 DSH 插件设置中启用；或按你的 DSH 版本用 `cordis.patch.yml` 引入。

## 使用

- **斜杠命令**：`/design-trim` —— 让当前 Agent 立即加载并执行本技能。
- **自动触发**：当你在做 / 改任意原型、页面、UI 时，Agent 会自动发现并加载该技能。

## 技能内容（v2）

`assets/design-trim.md` 结构：

1. 核心判据（判定三问）
2. 处置：5 选 1（Delete / Shorten / Move / Keep / Fix the cause）
3. 不搞一刀切
4. 按形态检测，不按类名（兼容 Tailwind / CSS-in-JS / AntD / MUI / Element）
5. 红线清单：绝不删（a11y / 错误提示 / 危险后果 / 格式约束 / 可选性）
6. 空状态与页尾填充
7. 删除后跟进代码层
8. 类目速查 C1–C10
9. 判例库

## 目录结构

```
dsh-design-trim/
├── index.js              # 技能 provider + /design-trim 命令
├── package.json
├── cordis.patch.yml
├── icon.svg
├── assets/
│   └── design-trim.md    # 技能正文（v2）
├── locale/{en,zh}.json
└── docs/
```

## 说明

- 技能内判例仅作写作参考，涉及的项目名已泛化。

## License

[MIT](./LICENSE)
