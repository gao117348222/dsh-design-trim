/**
 * design-trim 技能 provider + 斜杠命令 + 优化对比页的数据服务。
 *
 * 1) Skill provider：把「页面内容精简自检」技能（design-trim）注册进 dsh 的
 *    skills 注册表，使任意 Agent 都能通过技能目录发现并自动加载它。
 * 2) 斜杠命令：注册 `/design-trim`，让用户手动一键触发——向当前对话注入一条
 *    用户消息，要求模型立即加载并逐条执行该技能。
 * 3) 优化对比页（REQ-002）：保存每条「优化记录」（优化前 / 优化后 + 标注），
 *    并通过 /api/design-trim/* 供 Web Client 的对比页读取。
 *
 * 技能正文放在 assets/design-trim.md，resourceBase 指向 assets/ 目录，
 * 与内置 bundled 技能（如 dsh-badge）保持一致的形态。
 */

import { readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join, dirname, basename, resolve } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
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
  '必读——只要本次任务涉及「做 / 画 / 设计 / 写 / 改 / 调整 / 优化 prototype（原型）页面」，或任何前端界面 / UI 界面 / 页面（Web 后台、小程序、移动端 App、桌面端、H5、管理后台、Dashboard、表单页、详情页、列表页）的新增、创建、修改、重新设计、迭代、重构、改版，就必须先加载本技能并逐条对照，把「给评审者 / 实现者看、而不是给最终使用者看」的内容全部删掉。核心判据：这句话是给最终使用者（操作者）看的，还是给评审者 / 实现者看的？后者一律删。**判据按「这句话在干什么」的形态走，不按措辞白名单：复述块名 / 解释数据来历 / 讲操作后果 / 贴功能标签 / 教操作 / 交代系统怎么搭的 —— 命中形态就删，即使具体句子从没在判例里出现过。** 覆盖：原型元信息、常驻解释小字、**区块/卡片标题下的二级说明小字（panel__sub、.sub、任何标题正下方的灰字，只要在复述块名或解释数据来历/操作后果）**、页面级说明横幅、重复的块标题、草稿态与状态展示、冗余标签、装饰性 emoji / 符号、角色/系统身份描述与登录引导语（登录页「教师端 · 教学管理后台」「请使用XX账号登录」「页脚·系统署名」，「教师端登录」应精简为「登录」）、表单/操作区里的系统设计说明与关联指引（Form extra、字段旁灰字，如「此处仅做关联」「请到XX页修改」「同步生效」这类解释模块关系/去哪改的文本），以及一批默认不放的字段与交互。触发词（即使用户没说这些词，只要在动原型/页面就应触发）：原型、做原型、画原型、改原型、页面、界面、UI、前端、设计页面、新建页面、修改页面、调整页面、重做页面、页面改版、界面调整、页面精简、删掉这段文字、说明小字、解释小字、二级说明、列表副标题、卡下小字、panel__sub、标题下小字、复述块名、数据来历、说明横幅、太啰嗦、不需要状态、不要草稿、重复标题、登录页、教师端、教学管理后台、页脚文字、副标题、独立维护、仅做关联、此处仅、同步生效、关联说明、系统说明、配了才显示、不配则不显示、才会显示、则显示、设计自检、页面检查、支持检索、附件归档、来源冗余、功能特性说明、刻意页签、角色页签、分群切换、emoji、表情符号。'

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
/** Services required by the bundled provider, the slash command, and the compare-record tools. */
export const inject = ['skills', 'commands', 'tools']

// ---------------------------------------------------------------------------
// 优化记录存储（profile 目录下的 design-trim-store.json）
// ---------------------------------------------------------------------------

const STORE_FILE = 'design-trim-store.json'

function profileDir() {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR
  const profile = process.env.DSH_PROFILE || 'desktop'
  return join(homedir(), '.dsh', 'profiles', profile)
}

function storeFilePath() {
  return join(profileDir(), STORE_FILE)
}

function emptyStore() {
  return { version: 1, records: [] }
}

async function readStore() {
  try {
    const raw = JSON.parse(await readFile(storeFilePath(), 'utf8'))
    if (raw && Array.isArray(raw.records)) return raw
  } catch (e) { /* 首次使用或文件损坏：按空库处理 */ }
  return emptyStore()
}

async function writeStore(store) {
  const target = storeFilePath()
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, JSON.stringify(store, null, 2), 'utf8')
  return store
}

/** 一条记录对外的摘要（列表页用）。 */
function summarizeRecord(rec) {
  let markCount = 0
  const pages = Array.isArray(rec.pages) ? rec.pages : []
  for (const p of pages) markCount += Array.isArray(p.marks) ? p.marks.length : 0
  return {
    id: rec.id,
    time: rec.time || rec.createdAt || 0,
    pageCount: pages.length,
    markCount,
    sessionId: rec.sessionId || '',
    turn: rec.turn == null ? null : rec.turn,
  }
}

const MARK_TYPES = new Set(['delete', 'shorten', 'move', 'fix'])

function normalizeRecordInput(input) {
  const src = input && typeof input === 'object' ? input : {}
  const pagesSrc = Array.isArray(src.pages) ? src.pages : []
  const pages = []
  for (const p of pagesSrc) {
    if (!p || typeof p !== 'object') continue
    const marksSrc = Array.isArray(p.marks) ? p.marks : []
    const marks = []
    for (let i = 0; i < marksSrc.length; i++) {
      const m = marksSrc[i]
      if (!m || typeof m !== 'object') continue
      const original = typeof m.original === 'string' ? m.original : ''
      if (!original) continue
      const no = Number.isFinite(Number(m.no)) ? Number(m.no) : (i + 1)
      const type = MARK_TYPES.has(m.type) ? m.type : 'delete'
      const mark = { no, type, original, reason: typeof m.reason === 'string' ? m.reason : '' }
      if (typeof m.after === 'string' && m.after) mark.after = m.after
      if (typeof m.where === 'string' && m.where) mark.where = m.where
      marks.push(mark)
    }
    if (!marks.length) continue // 没有改动的页面不进记录
    marks.sort((a, b) => a.no - b.no)
    const pageOut = {
      name: typeof p.name === 'string' && p.name ? p.name : '未命名页面',
      before: typeof p.before === 'string' ? p.before : '',
      after: typeof p.after === 'string' ? p.after : '',
      marks,
    }
    if (typeof p.file === 'string' && p.file) pageOut.file = p.file
    if (Array.isArray(p.kept)) pageOut.kept = p.kept.map(Number).filter((x) => Number.isFinite(x))
    pages.push(pageOut)
  }
  if (!pages.length) return null
  const record = {
    id: typeof src.id === 'string' && src.id ? src.id : ('dtr-' + Date.now().toString(36) + '-' + randomUUID().slice(0, 8)),
    time: Number.isFinite(Number(src.time)) && Number(src.time) > 0 ? Number(src.time) : Date.now(),
    sessionId: typeof src.sessionId === 'string' ? src.sessionId : '',
    turn: Number.isFinite(Number(src.turn)) ? Number(src.turn) : null,
    pages,
  }
  return record
}

function mergePages(a, b) {
  const out = Array.isArray(a) ? a.slice() : []
  for (const p of (Array.isArray(b) ? b : [])) {
    const idx = out.findIndex((x) => x.name === p.name)
    if (idx >= 0) {
      const prev = out[idx]
      out[idx] = { ...p, kept: p.kept !== undefined ? p.kept : (prev.kept || []) }
    } else out.push(p)
  }
  return out
}

function isPlaceholderOnlyAfter(html) {
  const s = String(html || '')
  if (!s) return true
  if (!s.includes('data-rst')) return false
  const stripped = s.replace(/<span[^>]*data-rst="\d+"[^>]*>\s*<\/span>/g, '').replace(/\s/g, '')
  return stripped.length === 0
}

/** 记录里 after 只剩 data-rst 占位（agent 没给整页 HTML）时：从 page.file 当前内容补回整页 after。 */
async function workspacePathForSession(sessionId) {
  try {
    const p = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'storages', 'workspace.json')
    const j = JSON.parse(await readFile(p, 'utf8'))
    const ws = (j.tables && j.tables.workspaces) || j.workspaces || {}
    for (const v of Object.values(ws)) {
      if (Array.isArray(v.sessionIds) && v.sessionIds.includes(sessionId)) return v.path || ''
    }
  } catch (e) {}
  return ''
}

async function repairRecordAfter(rec) {
  if (!rec || !Array.isArray(rec.pages)) return false
  let changed = false
  let root = ''
  for (const page of rec.pages) {
    if (!isPlaceholderOnlyAfter(page.after)) continue
    if (!page.file) continue
    if (/^([A-Za-z]:[\\/]|\/)/.test(page.file)) root = ''
    else if (!root) root = await workspacePathForSession(rec.sessionId)
    const fp = /^([A-Za-z]:[\\/]|\/)/.test(page.file) ? page.file : join(root, page.file)
    try {
      const st = await stat(fp)
      if (!st.isFile() || st.size < 500) continue
      const text = await readFile(fp, 'utf8')
      if (text.length > String(page.after || '').length * 3) { page.after = text; changed = true }
    } catch (e) {}
  }
  return changed
}

function escapeHtmlText(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 按 page.kept 把 page.after（data-rst 占位）填成当前「优化后」结果。 */
function buildAfterResultHtml(page) {
  const keptSet = new Set((Array.isArray(page.kept) ? page.kept : []).map(Number))
  let html = page.after || ''
  for (const m of (page.marks || [])) {
    const isKept = keptSet.has(Number(m.no))
    let inner
    if (isKept) inner = escapeHtmlText(m.original || '')
    else if (m.type === 'move' && m.after) inner = '<span class="mock-pill">' + escapeHtmlText(m.after) + '</span>'
    else inner = escapeHtmlText(m.after || '')
    const re = new RegExp('(<[a-zA-Z][^>]*\\bdata-rst="' + m.no + '"[^>]*>)([\\s\\S]*?)(</[a-zA-Z][^>]*>)')
    html = html.replace(re, function (_, a, _c, b) { return a + inner + b })
  }
  return html
}

async function upsertRecord(input) {
  const rec = normalizeRecordInput(input)
  if (!rec) return null
  try { await repairRecordAfter(rec) } catch (e) {}
  const store = await readStore()
  if (rec.sessionId && rec.turn != null) {
    const idx = store.records.findIndex((r) => r.sessionId === rec.sessionId && r.turn === rec.turn)
    if (idx >= 0) {
      const prev = store.records[idx]
      const merged = { ...prev, ...rec, id: prev.id, time: prev.time, pages: mergePages(prev.pages, rec.pages) }
      store.records[idx] = merged
      await writeStore(store)
      return merged
    }
  }
  store.records.push(rec)
  await writeStore(store)
  return rec
}

// ---------------------------------------------------------------------------
// 优化前快照（「改动前自动留下」）
// ---------------------------------------------------------------------------

/** sessionId -> Map<文件路径, 文件原文> */
const snapshots = new Map()

async function listHtmlFiles(dir) {
  const out = []
  async function walk(d, depth) {
    if (depth > 4 || out.length >= 200) return
    let ents = []
    try { ents = await readdir(d, { withFileTypes: true }) } catch (e) { return }
    for (const e of ents) {
      if (out.length >= 200) return
      if (e.name === 'node_modules' || e.name === '.git' || e.name === '_tmp' || e.name === 'dist') continue
      const fp = join(d, e.name)
      if (e.isDirectory()) await walk(fp, depth + 1)
      else if (/\.html?$/i.test(e.name)) {
        try { const st = await stat(fp); if (st.size <= 2 * 1024 * 1024) out.push(fp) } catch (e) {}
      }
    }
  }
  await walk(dir, 0)
  return out
}

async function captureSnapshots(agent) {
  if (!agent) return 0
  const sid = agent.id
  const wd = ctxForSnapshot && ctxForSnapshot.get('workingDirectory')
  let cwd = ''
  try { cwd = (wd && typeof wd.get === 'function' ? wd.get(agent.session) : '') || '' } catch (e) { cwd = '' }
  if (!cwd) { try { cwd = agent.session && agent.session.meta && agent.session.meta.cwd ? agent.session.meta.cwd : '' } catch (e) {} }
  if (!cwd) return 0
  const files = await listHtmlFiles(cwd)
  const map = new Map()
  for (const fp of files) {
    try { map.set(fp, await readFile(fp, 'utf8')) } catch (e) {}
  }
  if (map.size) snapshots.set(sid, map)
  return map.size
}

let ctxForSnapshot = null

function lookupSnapshot(sid, page) {
  const snap = snapshots.get(sid)
  if (!snap) return ''
  if (page && typeof page.file === 'string' && page.file) {
    for (const [fp, content] of snap.entries()) {
      if (fp === page.file || fp.endsWith(page.file) || basename(fp) === basename(page.file)) return content
    }
  }
  if (page && typeof page.name === 'string' && page.name) {
    for (const [fp, content] of snap.entries()) {
      if (basename(fp).includes(page.name)) return content
    }
  }
  return ''
}

// ---------------------------------------------------------------------------
// 轮次追踪（记录是第几轮生成 → 「查看对比」入口在 turnTail 里按 turn 找）
// ---------------------------------------------------------------------------

const lastTurnBySession = new Map()

// ---------------------------------------------------------------------------
// HTTP routes（Web Client 以同源 fetch 调用；只对 owner peer 开放）
// ---------------------------------------------------------------------------

function json(status, body) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

async function readBody(request) {
  try { return await request.json() } catch (e) { return null }
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

function makeRecordTool() {
  return {
    name: 'design_trim_record',
    description: '保存 design-trim 一轮优化的「优化对比」记录：优化前/优化后的页面 HTML + 每处被处置文字的标注。在一轮 design-trim 修改完成后调用一次；只传有改动的页面（没有改动的页面不要传）。',
    parameters: {
      type: 'object',
      properties: {
        pages: {
          type: 'array',
          description: '本轮有改动的页面（按原页面顺序）',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: '页面名，如「课程管理」' },
              file: { type: 'string', description: '页面文件路径（可选；给了就从优化前快照取 before）' },
              before: { type: 'string', description: '优化前页面 HTML（原文）；不传时尝试用 design_trim_snapshot 的快照' },
              after: { type: 'string', description: '优化后的整页 HTML（与 before 一样是一份完整页面，不要只写占位）。每处标注的原位置用 <span data-rst="N"></span> 占位（N=标注 no；删除留空；缩短/挪动/修根因的 after 文字填占位里）' },
              marks: {
                type: 'array',
                description: '本页每一处被处置文字的标注。no 从 1 连续编号',
                items: {
                  type: 'object',
                  properties: {
                    no: { type: 'number', description: '页面内编号，从 1 连续' },
                    type: { type: 'string', enum: ['delete', 'shorten', 'move', 'fix'], description: '处置：delete 删除 / shorten 缩短 / move 挪动 / fix 修根因' },
                    original: { type: 'string', description: '原文（优化前里的完整原文）' },
                    reason: { type: 'string', description: '一句原因，如「页面级说明横幅 · C3」' },
                    after: { type: 'string', description: '缩短 / 挪动 / 修根因后的文字（可选）' },
                    where: { type: 'string', description: '挪动的去处（move 必填，如「分类 pill」）' },
                  },
                  required: ['no', 'type', 'original', 'reason'],
                },
              },
            },
            required: ['name', 'after', 'marks'],
          },
        },
      },
      required: ['pages'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          id: { type: 'string' },
          pageCount: { type: 'number' },
          markCount: { type: 'number' },
          message: { type: 'string' },
        },
        required: ['ok'],
      },
      render: (args, value) => [{
        type: 'text',
        text: value && value.ok
          ? ('已生成优化记录 ' + value.id + '：' + value.pageCount + ' 个页面，' + value.markCount + ' 处标注。')
          : ('未保存：' + ((value && value.message) || '无有效页面')),
      }],
    },
    async execute(args, exec) {
      const sid = exec && exec.agent ? exec.agent.id : ''
      const turn = exec && exec.log && typeof exec.log.turn === 'number' ? exec.log.turn : (lastTurnBySession.get(sid) == null ? null : lastTurnBySession.get(sid))
      const input = args && typeof args === 'object' ? args : {}
      const pages = Array.isArray(input.pages) ? input.pages : []
      const withBefore = pages.map((p) => {
        if (p && !(typeof p.before === 'string' && p.before)) {
          const fromSnap = lookupSnapshot(sid, p)
          if (fromSnap) return { ...p, before: fromSnap }
        }
        return p
      })
      const rec = await upsertRecord({ pages: withBefore, sessionId: sid, turn })
      if (!rec) return { ok: false, message: '没有有效页面（marks 为空或 pages 为空）' }
      let markCount = 0
      for (const p of rec.pages) markCount += p.marks.length
      return { ok: true, id: rec.id, pageCount: rec.pages.length, markCount }
    },
  }
}

function makeSnapshotTool() {
  return {
    name: 'design_trim_snapshot',
    description: '在 design-trim 开始改页面之前调用：把本轮要优化的页面原文存为「优化前」快照（只读文件，不改文件）。不传 files 时自动快照当前工作区的 .html 文件。',
    parameters: {
      type: 'object',
      properties: {
        files: { type: 'array', items: { type: 'string' }, description: '页面文件路径列表（可省略）' },
      },
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, count: { type: 'number' }, message: { type: 'string' } }, required: ['ok'] },
      render: (args, value) => [{ type: 'text', text: value && value.ok ? ('已保存优化前快照：' + value.count + ' 个文件。') : ('快照失败：' + ((value && value.message) || '')) }],
    },
    async execute(args, exec) {
      const sid = exec && exec.agent ? exec.agent.id : ''
      const a = args && typeof args === 'object' ? args : {}
      let cwd = ''
      try { const wd = ctxForSnapshot && ctxForSnapshot.get('workingDirectory'); if (wd && typeof wd.get === 'function') cwd = wd.get(exec.agent.session) || '' } catch (e) {}
      if (!cwd) { try { cwd = exec.agent.session.meta.cwd } catch (e) {} }
      if (!cwd) return { ok: false, message: 'no working directory' }
      let files = Array.isArray(a.files) && a.files.length ? a.files : await listHtmlFiles(cwd)
      const map = new Map()
      for (const f of files) {
        const fp = f && (f.startsWith('/') || /^[A-Za-z]:[\\/]/.test(f)) ? f : join(cwd, String(f))
        try { map.set(fp, await readFile(fp, 'utf8')) } catch (e) {}
      }
      if (!map.size) return { ok: false, message: '没有可快照的文件' }
      snapshots.set(sid, map)
      return { ok: true, count: map.size }
    },
  }
}

// ---------------------------------------------------------------------------
// apply
// ---------------------------------------------------------------------------

export function apply(ctx) {
  ctxForSnapshot = ctx

  ctx.skills.registerProvider(() => provider)

  ctx.commands.register({
    definitionId: CommandDefinitionId('@local/dsh-design-trim'),
    name: 'design-trim',
    description: '加载并执行 design-trim 技能：页面内容精简自检（删掉给评审/实现者看的文字）',
    handler: (invocation) => {
      try { void captureSnapshots(invocation.agent) } catch (e) {}
      invocation.agent.followup(
        createUserMessage({
          content: [{ type: 'text', text: COMMAND_PROMPT }],
          source: { kind: 'user' },
        }),
      )
      return { kind: 'success', text: '已触发 design-trim 技能：正在对当前页面做内容精简自检。' }
    },
  })

  // 轮次追踪：session/event 是 post-commit 事件流
  try {
    ctx.on('session/event', (session, event) => {
      if (!event || !session) return
      if (event.type === 'turn/start' && event.data && typeof event.data.turn === 'number') {
        lastTurnBySession.set(session.id, event.data.turn)
      }
    })
  } catch (e) {}

  // Tools：给模型用的优化记录 / 快照入口
  try {
    ctx.tools.register(makeRecordTool())
    ctx.tools.register(makeSnapshotTool())
  } catch (e) {
    ctx.logger && ctx.logger.warn && ctx.logger.warn('design-trim: tool register failed: ' + (e && e.message ? e.message : e))
  }

  // HTTP routes：Web Client 的对比页调用
  const route = (path, handler) => {
    ctx.inject(['connection'], (connCtx) => {
      const conn = connCtx.get('connection')
      const register = typeof conn?.fetch?.register === 'function' ? conn.fetch.register.bind(conn.fetch) : undefined
      if (register === undefined) return
      connCtx.effect(() => register({ path, methods: ['POST'], requestBody: 'buffered', fetch: handler }), `design-trim: ${path}`)
    })
  }

  route('/api/design-trim/list', async () => {
    try {
      const store = await readStore()
      const records = store.records.map(summarizeRecord).sort((a, b) => (b.time || 0) - (a.time || 0))
      return json(200, { ok: true, records })
    } catch (e) { return json(500, { ok: false, error: String(e?.message || e) }) }
  })

  route('/api/design-trim/get', async (request) => {
    try {
      const body = await readBody(request)
      if (!body || typeof body.id !== 'string') return json(400, { ok: false, error: 'id required' })
      const store = await readStore()
      const rec = store.records.find((r) => r.id === body.id)
      if (!rec) return json(404, { ok: false, error: 'not found' })
      try { if (await repairRecordAfter(rec)) await writeStore(store) } catch (e) {}
      return json(200, { ok: true, record: rec })
    } catch (e) { return json(500, { ok: false, error: String(e?.message || e) }) }
  })

  route('/api/design-trim/forTurn', async (request) => {
    try {
      const body = await readBody(request)
      if (!body || typeof body.sessionId !== 'string' || typeof body.turn !== 'number') {
        return json(400, { ok: false, error: 'sessionId and turn required' })
      }
      const store = await readStore()
      const records = store.records
        .filter((r) => r.sessionId === body.sessionId && r.turn === body.turn)
        .map(summarizeRecord)
        .sort((a, b) => (b.time || 0) - (a.time || 0))
      return json(200, { ok: true, records })
    } catch (e) { return json(500, { ok: false, error: String(e?.message || e) }) }
  })

  route('/api/design-trim/save', async (request) => {
    try {
      const body = await readBody(request)
      const rec = await upsertRecord(body || {})
      if (!rec) return json(400, { ok: false, error: 'no valid pages' })
      let markCount = 0
      for (const p of rec.pages) markCount += p.marks.length
      return json(200, { ok: true, id: rec.id, pageCount: rec.pages.length, markCount })
    } catch (e) { return json(500, { ok: false, error: String(e?.message || e) }) }
  })

  route('/api/design-trim/saveKeep', async (request) => {
    try {
      const body = await readBody(request)
      if (!body || typeof body.id !== 'string' || !Array.isArray(body.pages)) {
        return json(400, { ok: false, error: 'id and pages required' })
      }
      const store = await readStore()
      const rec = store.records.find((r) => r.id === body.id)
      if (!rec) return json(404, { ok: false, error: 'not found' })
      const warnings = []
      const wrote = []
      for (let i = 0; i < body.pages.length; i++) {
        const ch = body.pages[i] || {}
        let page = null
        if (Number.isInteger(ch.index) && rec.pages[ch.index]) page = rec.pages[ch.index]
        if (!page && typeof ch.name === 'string') page = rec.pages.find((p) => p.name === ch.name)
        if (!page) continue
        const valid = new Set((page.marks || []).map((m) => Number(m.no)))
        page.kept = (Array.isArray(ch.kept) ? ch.kept : []).map(Number).filter((x) => valid.has(x)).sort((a, b) => a - b)
        if (page.file) {
          try {
            const fp = page.file.startsWith('/') || /^[A-Za-z]:[\\/]/.test(page.file) ? page.file : resolve(process.cwd(), page.file)
            await writeFile(fp, buildAfterResultHtml(page), 'utf8')
            wrote.push(fp)
          } catch (e) { warnings.push(String(e && e.message ? e.message : e)) }
        }
      }
      await writeStore(store)
      return json(200, { ok: true, saved: rec.id, wrote, warnings })
    } catch (e) { return json(500, { ok: false, error: String(e && e.message || e) }) }
  })

  route('/api/design-trim/reset', async () => {
    try { await writeStore(emptyStore()); return json(200, { ok: true }) } catch (e) { return json(500, { ok: false, error: String(e?.message || e) }) }
  })
}
