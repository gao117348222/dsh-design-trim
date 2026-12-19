/**
 * 自测用：从 03_prototype/design-trim-优化对比页.html 的原型数据生成「优化记录」 demo 数据，
 * 写入 <DSH_PROFILE_DIR>/design-trim-store.json，供优化对比页的本地自测。
 *
 * 用法：node 04_dev/tools/build-demo-records.mjs [输出路径]
 *      默认写 %DSH_PROFILE_DIR%/design-trim-store.json
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const here = dirname(fileURLToPath(import.meta.url))
const protoPath = join(here, '..', '..', '03_prototype', 'design-trim-优化对比页.html')

function decodeEntities(s) {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function extractTemplate(src, name) {
  const re = new RegExp('var\\s+' + name + '\\s*=\\s*`([\\s\\S]*?)`;')
  const m = re.exec(src)
  if (!m) throw new Error('missing ' + name)
  return m[1]
}

function parseMarks(beforeHtml) {
  const marks = []
  const re = /<span class="mk ([^">]*)("[^>]*)?>([\s\S]*?)<span class="mk-no">(\d+)<\/span><\/span>/g
  let m
  while ((m = re.exec(beforeHtml))) {
    const attrStr = m[0].slice(0, m[0].indexOf('>') + 1)
    const dataNo = /data-no="(\d+)"/.exec(attrStr)
    const dataType = /data-type="([^"]+)"/.exec(attrStr)
    const dataOriginal = /data-original="([^"]*)"/.exec(attrStr)
    const dataReason = /data-reason="([^"]*)"/.exec(attrStr)
    const dataAfter = /data-after="([^"]*)"/.exec(attrStr)
    const mark = {
      no: Number(dataNo ? dataNo[1] : m[4]),
      type: dataType ? dataType[1] : 'delete',
      original: decodeEntities(dataOriginal ? dataOriginal[1] : ''),
      reason: decodeEntities(dataReason ? dataReason[1] : ''),
      ...(dataAfter ? { after: decodeEntities(dataAfter[1]) } : {}),
    }
    // 演示数据给 shorten / move 补「去处」（AC-COMPARE-34 要显示改后文字与去处）
    if (mark.type === 'shorten') mark.where = '列表标题下方'
    if (mark.type === 'move') mark.where = '分类 pill'
    marks.push(mark)
  }
  marks.sort((a, b) => a.no - b.no)
  return marks
}

function stripMarks(html) {
  return html.replace(/<span class="mk ([^">]*)("[^>]*)?>([\s\S]*?)<span class="mk-no">\d+<\/span><\/span>/g, '$3')
}

const src = await readFile(protoPath, 'utf8')
const beforeTpl = extractTemplate(src, 'BEFORE_HTML')
const afterTpl = extractTemplate(src, 'AFTER_HTML')
const namesMatch = /var PAGE_NAMES = \[([^\]]+)\]/.exec(src)
const names = namesMatch[1].split(',').map((s) => s.trim().replace(/^'|'$/g, ''))
const demoSourceDir = join(here, '..', 'selftest', 'demo-source')

function escapeHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }
function fillAfter(afterHtml, marks, keptNumbers) {
  const kept = new Set((keptNumbers || []).map(Number))
  let html = afterHtml
  for (const m of marks) {
    const isKept = kept.has(Number(m.no))
    let inner
    if (isKept) inner = escapeHtml(m.original || '')
    else if (m.type === 'move' && m.after) inner = '<span class="mock-pill">' + escapeHtml(m.after) + '</span>'
    else inner = escapeHtml(m.after || '')
    const re = new RegExp('(<[a-zA-Z][^>]*\\bdata-rst="' + m.no + '"[^>]*>)([\\s\\S]*?)(</[a-zA-Z][^>]*>)')
    html = html.replace(re, function (_, a, c, b) { return a + inner + b })
  }
  return html
}

const beforePlain = stripMarks(beforeTpl)
const marks = parseMarks(beforeTpl)
console.log('pages', names.length, 'marks', marks.length)

const pages = names.map((name) => ({
  name,
  file: join(demoSourceDir, name + '.html'),
  kept: [],
  before: beforePlain.split('课程管理').join(name),
  after: afterTpl.split('课程管理').join(name),
  marks,
}))

const record = {
  id: 'demo-record-28',
  time: Date.parse('2026-12-19T14:32:00+08:00'),
  sessionId: '',
  turn: null,
  pages,
}

const record2 = {
  id: 'demo-record-1',
  time: Date.parse('2026-12-18T09:15:00+08:00'),
  sessionId: '',
  turn: null,
  pages: [{ name: names[1], file: join(demoSourceDir, names[1] + '.html'), kept: [], before: beforePlain.split('课程管理').join(names[1]), after: afterTpl.split('课程管理').join(names[1]), marks }],
}

await mkdir(demoSourceDir, { recursive: true })
for (const p of pages) await writeFile(p.file, fillAfter(p.after, p.marks, []), 'utf8')
const store = { version: 1, records: [record, record2] }
const out = process.argv[2] || join(process.env.DSH_PROFILE_DIR || join(homedir(), '.dsh', 'profiles', process.env.DSH_PROFILE || 'desktop'), 'design-trim-store.json')
await mkdir(dirname(out), { recursive: true })
await writeFile(out, JSON.stringify(store, null, 2), 'utf8')
let totalMarks = 0
for (const p of pages) totalMarks += p.marks.length
console.log('wrote', out, 'records', store.records.length, 'totalMarks', totalMarks)
