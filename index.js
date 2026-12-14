/**
 * design-trim 技能 provider + 斜杠命令。
 *
 * 1) Skill provider：把「页面内容精简自检」技能（design-trim）注册进 dsh 的
 *    skills 注册表，使任意 Agent 都能通过技能目录发现并自动加载它。
 * 2) 斜杠命令：注册 `/design-trim`，让用户手动一键触发——向当前对话注入一条
 *    用户消息，要求模型立即加载并逐条执行该技能。
 *
 * 技能正文放在 assets/design-trim.md，resourceBase 指向 assets/ 目录，
 * 与内置 bundled 技能（如 dsh-badge）保持一致的形态。
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { BUNDLED_SKILL_RANK } from '@deepseek-ai/dsh-skill'
import { CommandDefinitionId } from '@deepseek-ai/dsh-commands'
import { createUserMessage } from '@deepseek-ai/dsh-llm'

const PROVIDER_NAME = 'design-trim'
const SKILL_BODY_URL = new URL('./assets/design-trim.md', import.meta.url)
const RESOURCE_BASE = {
  kind: 'directory',
  path: fileURLToPath(new URL('./assets/', import.meta.url)),
}
const INVOCATION = { modelInvocable: true, userInvocable: true }

const DESCRIPTION =
  '必读——只要本次任务涉及「做 / 画 / 设计 / 写 / 改 / 调整 / 优化 prototype（原型）页面」，或任何前端界面 / UI 界面 / 页面（Web 后台、小程序、移动端 App、桌面端、H5、管理后台、Dashboard、表单页、详情页、列表页）的新增、创建、修改、重新设计、迭代、重构、改版，就必须先加载本技能并逐条对照，把「给评审者 / 实现者看、而不是给最终使用者看」的内容全部删掉。核心判据：这句话是给最终使用者（操作者）看的，还是给评审者 / 实现者看的？后者一律删。**判据按「这句话在干什么」的形态走，不按措辞白名单：复述块名 / 解释数据来历 / 讲操作后果 / 贴功能标签 / 教操作 / 交代系统怎么搭的 —— 命中形态就删，即使具体句子从没在判例里出现过。** 覆盖：原型元信息、常驻解释小字、**区块/卡片标题下的二级说明小字（panel__sub、.sub、任何标题正下方的灰字，只要在复述块名或解释数据来历/操作后果）**、页面级说明横幅、重复的块标题、草稿态与状态展示、冗余标签、角色/系统身份描述与登录引导语（登录页「教师端 · 教学管理后台」「请使用XX账号登录」「页脚·系统署名」，「教师端登录」应精简为「登录」）、表单/操作区里的系统设计说明与关联指引（Form extra、字段旁灰字，如「此处仅做关联」「请到XX页修改」「同步生效」这类解释模块关系/去哪改的文本），以及一批默认不放的字段与交互。触发词（即使用户没说这些词，只要在动原型/页面就应触发）：原型、做原型、画原型、改原型、页面、界面、UI、前端、设计页面、新建页面、修改页面、调整页面、重做页面、页面改版、界面调整、页面精简、删掉这段文字、说明小字、解释小字、二级说明、列表副标题、卡下小字、panel__sub、标题下小字、复述块名、数据来历、说明横幅、太啰嗦、不需要状态、不要草稿、重复标题、登录页、教师端、教学管理后台、页脚文字、副标题、独立维护、仅做关联、此处仅、同步生效、关联说明、系统说明、配了才显示、不配则不显示、才会显示、则显示、设计自检、页面检查、支持检索、附件归档、来源冗余、功能特性说明、刻意页签、角色页签、分群切换。'

const CANDIDATE = {
  name: PROVIDER_NAME,
  description: DESCRIPTION,
  invocation: INVOCATION,
  provider: PROVIDER_NAME,
  source: 'bundled',
  resourceBase: RESOURCE_BASE,
  rank: BUNDLED_SKILL_RANK,
  locator: SKILL_BODY_URL,
}

const provider = {
  name: PROVIDER_NAME,
  list: () => Promise.resolve([CANDIDATE]),
  async get(_candidate) {
    return {
      name: CANDIDATE.name,
      description: CANDIDATE.description,
      invocation: CANDIDATE.invocation,
      provider: CANDIDATE.provider,
      source: CANDIDATE.source,
      resourceBase: RESOURCE_BASE,
      content: await readFile(SKILL_BODY_URL, 'utf8'),
    }
  },
}

/** 斜杠命令触发时注入给模型的用户消息正文。 */
const COMMAND_PROMPT =
  '请立即加载 design-trim 技能（用 skill 工具）并严格逐条执行：对当前正在做/改的页面做「页面内容精简自检」，把「给评审者 / 实现者看、而不是给最终使用者看」的内容全部删掉。执行时先读技能正文，再按清单逐条核对并给出改动。若当前没有具体页面上下文，请先问我这是哪一版页面/哪个文件。'

/** Cordis plugin name. */
export const name = 'design-trim'
/** Services required by the bundled provider and the slash command. */
export const inject = ['skills', 'commands']

/** Register the `design-trim` skill provider and the `/design-trim` command. */
export function apply(ctx) {
  ctx.skills.registerProvider(() => provider)

  ctx.commands.register({
    definitionId: CommandDefinitionId('@local/dsh-design-trim'),
    name: 'design-trim',
    description: '加载并执行 design-trim 技能：页面内容精简自检（删掉给评审/实现者看的文字）',
    handler: (invocation) => {
      invocation.agent.followup(
        createUserMessage({
          content: [{ type: 'text', text: COMMAND_PROMPT }],
          source: { kind: 'user' },
        }),
      )
      return { kind: 'success', text: '已触发 design-trim 技能：正在对当前页面做内容精简自检。' }
    },
  })
}
