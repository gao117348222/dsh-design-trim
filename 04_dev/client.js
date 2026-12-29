/**
 * design-trim 优化对比页 —— Web Client 半部。
 *
 * 在 Web 页面里注册：
 *  - main[key=design-trim]                → 优化对比页（由「查看对比」入口打开）
 *  - conversation.chat.turnTail           → 本轮回复末尾的「查看对比」入口
 *
 * 数据通过 /api/design-trim/* 的 exact fetch 路由从 Host 读取。
 * 纯 JS（无构建）：window.__ModuleLoader__.load 懒工厂。
 */
window.__ModuleLoader__.load({
  id: 'dsh-design-trim',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } = React

    const TYPE_LABEL = { delete: '删除', shorten: '缩短', move: '挪动', fix: '修根因' }
    const TYPE_KEYS = ['delete', 'shorten', 'move', 'fix']
    const VIEW_OPTIONS = [
      ['split', '并排对比'],
      ['before', '仅看优化前'],
      ['after', '仅看优化后'],
    ]

    // ------------------------------------------------------------------ nav
    // 轻量模块内导航：当前要看的优化记录 id（由「查看对比」入口设置）。
    const NAV = { recordId: null }
    const NAV_SUBS = new Set()
    function setNav(patch) {
      if (patch.recordId !== undefined) NAV.recordId = patch.recordId
      NAV_SUBS.forEach(function (fn) { try { fn() } catch (e) {} })
    }
    function useNav() {
      const [, setTick] = useState(0)
      useEffect(function () {
        const fn = function () { setTick(function (x) { return x + 1 }) }
        NAV_SUBS.add(fn)
        return function () { NAV_SUBS.delete(fn) }
      }, [])
      return NAV
    }

    let clientCtx = null

    // ---------------------------------------------------------------- api
    async function api(op, body) {
      const res = await fetch('/api/design-trim/' + op, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      })
      let data = null
      try { data = await res.json() } catch (e) { data = null }
      if (!res.ok || !data || data.ok !== true) {
        const err = new Error((data && data.error) || ('HTTP ' + res.status))
        throw err
      }
      return data
    }

    function pad2(n) { return String(n).padStart(2, '0') }
    function fmtTime(ms) {
      const d = new Date(Number(ms) || 0)
      if (isNaN(d.getTime())) return ''
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
        ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
    }

    function keptSignature(map) {
      const parts = []
      Object.keys(map || {}).forEach(function (k) {
        const ks = Object.keys(map[k] || {}).map(Number).sort(function (a, b) { return a - b })
        if (ks.length) parts.push(k + ':' + ks.join(','))
      })
      parts.sort()
      return parts.join('|')
    }

    // ------------------------------------------------------- annotate HTML
    /** 原页面自带的 <style> 用 @scope 限定在 .dtp-pane-html 内，避免污染整个 DSH 界面；body/html 规则改 :scope。 */
    function scopeOriginalStyles(host) {
      host.querySelectorAll('style').forEach(function (s) {
        var css = s.textContent || ''
        css = css.replace(/(^|[},])\s*(?:html|body)\s*(?=[{,])/g, '$1 :scope')
        css = css.replace(/:root/g, ':scope')
        s.textContent = '@scope (.dtp-pane-html) {\n' + css + '\n}'
      })
    }

    /** 标注在 iframe 里用的最小样式（父文档的 .dtp-mk 样式不会穿透到 iframe）。 */
    const FRAME_MARK_CSS = `
.dtp-mk{position:relative;display:inline;border:1.5px dashed var(--mk-color,#dc2626);background:color-mix(in srgb,var(--mk-color,#dc2626) 10%,transparent);border-radius:3px;padding:0 2px;cursor:pointer;color:inherit;outline-offset:2px}
.dtp-mk:hover{background:color-mix(in srgb,var(--mk-color,#dc2626) 18%,transparent)}
.dtp-mk.is-active{background:color-mix(in srgb,var(--mk-color,#dc2626) 24%,transparent);box-shadow:0 0 0 2px var(--mk-color,#dc2626)}
.dtp-mk:focus-visible{outline:2px solid var(--mk-color,#dc2626)}
.dtp-mk-delete{--mk-color:#dc2626}.dtp-mk-shorten{--mk-color:#c26a08}.dtp-mk-move{--mk-color:#2563eb}.dtp-mk-fix{--mk-color:#7c3aed}
.dtp-mk-no{display:inline-block;min-width:13px;text-align:center;border-radius:8px;background:var(--mk-color,#dc2626);color:#fff;font-size:9px;font-weight:700;line-height:13px;padding:0 3px;margin-left:2px;vertical-align:1px}
.dtp-mk-preserved{--mk-color:#64748b;border-style:solid;background:#eef2f6}
.dtp-mk-kept{display:inline-block;margin-left:3px;padding:0 3px;border-radius:3px;background:#e2e8f0;color:#475569;font-size:9px;font-weight:700;line-height:13px}
`

    function injectFrameMarkStyles(doc) {
      if (!doc || doc.getElementById('dtp-frame-marks')) return
      const style = doc.createElement('style')
      style.id = 'dtp-frame-marks'
      style.textContent = FRAME_MARK_CSS
      ;(doc.head || doc.documentElement).appendChild(style)
    }

    /** 在 root 内把 marks 的原文包成高亮标注；doc 用于 iframe 内容文档。返回实际标注到的 no 列表。 */
    function annotateRoot(root, marks, keptMap, doc) {
      const d = doc || document
      const win = d.defaultView || window
      const NF = (win && win.NodeFilter) || NodeFilter
      const applied = []
      if (!root || !marks || !marks.length) return applied
      const sorted = marks.slice().sort(function (a, b) { return a.no - b.no })
      for (let i = 0; i < sorted.length; i++) {
        const m = sorted[i]
        const text = String(m.original == null ? '' : m.original)
        if (!text) continue
        const walker = d.createTreeWalker(root, NF.SHOW_TEXT, {
          acceptNode: function (node) {
            const p = node.parentElement
            if (p && p.closest('.dtp-mk')) return NF.FILTER_REJECT
            if (p && p.closest('style,script,title,noscript')) return NF.FILTER_REJECT
            return node.nodeValue && node.nodeValue.indexOf(text) >= 0 ? NF.FILTER_ACCEPT : NF.FILTER_SKIP
          },
        })
        const node = walker.nextNode()
        if (!node) continue
        const at = node.nodeValue.indexOf(text)
        let range
        try {
          range = d.createRange()
          range.setStart(node, at)
          range.setEnd(node, at + text.length)
        } catch (e) { continue }
        const kept = !!(keptMap && keptMap[String(m.no)])
        const span = d.createElement('span')
        const label = kept ? '已保留' : (TYPE_LABEL[m.type] || m.type)
        span.className = 'dtp-mk dtp-mk-' + m.type + (kept ? ' dtp-mk-preserved' : '')
        span.setAttribute('role', 'button')
        span.setAttribute('tabindex', '0')
        span.setAttribute('data-mk-no', String(m.no))
        span.setAttribute('data-mk-type', String(m.type))
        span.setAttribute('aria-label', '第 ' + m.no + ' 处，' + label + '：' + text)
        span.setAttribute('title', m.no + ' · ' + label + ' · ' + text.length + ' 字' + (kept ? ' · 已保留' : ''))
        try { range.surroundContents(span) } catch (e) { continue }
        const num = d.createElement('span')
        num.className = 'dtp-mk-no'
        num.textContent = String(m.no)
        span.appendChild(num)
        if (kept) {
          const tag = d.createElement('span')
          tag.className = 'dtp-mk-kept'
          tag.textContent = '已保留'
          span.appendChild(tag)
        }
        applied.push(m.no)
      }
      return applied
    }

    /**
     * 把「优化前」HTML 里的原文原位包成高亮标注。
     * 只改 DOM 结构（包 span），不改原文文本；找不到原文的标注跳过。
     */
    function annotateHtml(html, marks, keptMap) {
      if (!html) return ''
      if (!marks || !marks.length) return html
      const host = document.createElement('div')
      host.innerHTML = html
      host.querySelectorAll('script,iframe,object,embed,meta').forEach(function (n) { n.remove() })
      annotateRoot(host, marks, keptMap, document)
      scopeOriginalStyles(host)
      return host.innerHTML
    }

    /** 同步 iframe 内已有标注的「已保留」状态（不重建 iframe，避免闪烁/丢滚动）。 */
    function syncFrameMarks(doc, marks, keptMap) {
      if (!doc) return
      const byNo = {}
      ;(marks || []).forEach(function (m) { byNo[String(m.no)] = m })
      const els = doc.querySelectorAll('.dtp-mk')
      for (let i = 0; i < els.length; i++) {
        const el = els[i]
        const no = el.getAttribute('data-mk-no')
        const m = byNo[no]
        if (!m) continue
        const kept = !!(keptMap && keptMap[no])
        const text = String(m.original == null ? '' : m.original)
        const label = kept ? '已保留' : (TYPE_LABEL[m.type] || m.type)
        el.classList.toggle('dtp-mk-preserved', kept)
        el.setAttribute('aria-label', '第 ' + m.no + ' 处，' + label + '：' + text)
        el.setAttribute('title', m.no + ' · ' + label + ' · ' + text.length + ' 字' + (kept ? ' · 已保留' : ''))
        let tag = el.querySelector('.dtp-mk-kept')
        if (kept && !tag) {
          tag = doc.createElement('span')
          tag.className = 'dtp-mk-kept'
          tag.textContent = '已保留'
          el.appendChild(tag)
        } else if (!kept && tag) tag.remove()
      }
    }

    /** 整页 HTML 用 iframe srcdoc 渲染（脚本先执行出真实 DOM，再在 iframe 内做原位标注）。 */
    function DocFrame(props) {
      const ref = useRef(null)
      const latest = useRef(props)
      latest.current = props
      useEffect(function () {
        const f = ref.current
        if (!f) return
        let handledDoc = null
        const onLoad = function () {
          let d
          try { d = f.contentDocument } catch (e) { return }
          if (!d || !d.documentElement) return
          if (handledDoc === d) return
          if (d.URL === 'about:blank') return
          handledDoc = d
          d.addEventListener('click', function (e) {
            const el = e.target && e.target.closest ? e.target.closest('[data-mk-no]') : null
            if (el && latest.current.onMarkClick) latest.current.onMarkClick(Number(el.getAttribute('data-mk-no')))
          })
          d.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
              const el = e.target && e.target.closest ? e.target.closest('[data-mk-no]') : null
              if (el) { e.preventDefault(); if (latest.current.onMarkClick) latest.current.onMarkClick(Number(el.getAttribute('data-mk-no'))) }
            }
          })
          const p = latest.current
          if (p.marks && p.marks.length) {
            injectFrameMarkStyles(d)
            const nos = annotateRoot(d.body, p.marks, p.keptMap || {}, d)
            if (p.onAnnotated) p.onAnnotated(nos)
          } else if (p.onAnnotated) {
            p.onAnnotated([])
          }
        }
        f.addEventListener('load', onLoad)
        try {
          const d = f.contentDocument
          if (d && d.readyState === 'complete' && d.body && d.URL !== 'about:blank') onLoad()
        } catch (e) {}
        return function () { f.removeEventListener('load', onLoad) }
      }, [props.html])

      useEffect(function () {
        const f = ref.current
        if (!f) return
        try {
          const d = f.contentDocument
          if (d) syncFrameMarks(d, props.marks || [], props.keptMap || {})
        } catch (e) {}
      }, [props.marks, props.keptMap, props.html])

      return h('iframe', { ref: ref, className: 'dtp-frame', title: '页面预览', srcDoc: props.html })
    }

    /** 把「优化后」HTML 中的 data-rst 占位按 kept 填回原文（或改后文字）。 */
    function fillAfterHtml(page, keptMap) {
      const host = document.createElement('div')
      host.innerHTML = page.after || ''
      const marks = page.marks || []
      const byNo = {}
      marks.forEach(function (m) { byNo[String(m.no)] = m })
      const slots = host.querySelectorAll('[data-rst]')
      if (slots.length) {
        slots.forEach(function (el) {
          const no = el.getAttribute('data-rst')
          const m = byNo[no]
          if (!m) return
          const kept = !!(keptMap && keptMap[no])
          el.textContent = kept ? (m.original || '') : (m.after || '')
          el.classList.toggle('mock-pill', !kept && m.type === 'move')
        })
        scopeOriginalStyles(host)
        return host.innerHTML
      }
      return page.after || ''
    }

    // ------------------------------------------------------------- basics
    function CountText(props) {
      return h('span', { className: 'dtp-count-text' }, props.pages, ' 个页面 · 共 ', props.marks, ' 处标注')
    }

    function SkeletonPage() {
      const rows = []
      for (let i = 0; i < 9; i++) rows.push(h('div', { key: i, className: 'dtp-skel-row' }))
      return h('div', { className: 'dtp-root', 'aria-busy': 'true' },
        h('div', { className: 'dtp-topbar' },
          h('div', { className: 'dtp-topbar-left' }, h('h1', { className: 'dtp-title' }, '删繁'), h('span', { className: 'dtp-skel-line is-time' })),
          h('span', { className: 'dtp-skel-line is-summary' })),
        h('div', { className: 'dtp-layout' },
          h('aside', { className: 'dtp-pages' },
            h('div', { className: 'dtp-pages-head' }, '页面'),
            h('div', { className: 'dtp-pages-scroll' }, rows)),
          h('main', { className: 'dtp-main' },
            h('div', { className: 'dtp-skel-block is-title' }),
            h('div', { className: 'dtp-skel-block is-toolbar' }),
            h('div', { className: 'dtp-compare is-split' },
              h('div', { className: 'dtp-skel-pane' }),
              h('div', { className: 'dtp-skel-pane' })),
            h('div', { className: 'dtp-skel-block is-list' }))))
    }

    function ErrorView(props) {
      return h('div', { className: 'dtp-root' },
        h('div', { className: 'dtp-state', role: 'alert' },
          h('p', { className: 'dtp-state-title' }, '加载失败，请重试'),
          h('button', { type: 'button', className: 'dtp-btn', onClick: props.onRetry }, '重试')))
    }

    // -------------------------------------------------------- records list
    function EmptyState(props) {
      const [msg, setMsg] = useState('')
      const onClick = useCallback(function () {
        let copied = false
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText('/design-trim')
            copied = true
          }
        } catch (e) {}
        setMsg(copied ? '已复制 /design-trim，粘贴到对话框即可' : '请到对话框输入 /design-trim')
      }, [])
      return h('div', { className: 'dtp-state dtp-empty' },
        h('p', { className: 'dtp-state-title' }, '还没有优化记录'),
        h('button', { type: 'button', className: 'dtp-btn', onClick: onClick }, '用 /design-trim 优化一个页面'),
        msg ? h('p', { className: 'dtp-empty-note', role: 'status' }, msg) : null)
    }

    // ---------------------------------------------------------- detail card
    function DetailPopover(props) {
      const m = props.mark
      const kept = !!props.kept
      const closeRef = useRef(null)
      const boxRef = useRef(null)
      const [pos, setPos] = useState(null)

      useEffect(function () {
        if (!m) return
        const onKey = function (e) { if (e.key === 'Escape') props.onClose() }
        window.addEventListener('keydown', onKey)
        if (closeRef.current && closeRef.current.focus) closeRef.current.focus()
        return function () { window.removeEventListener('keydown', onKey) }
      }, [m && m.no])

      // 锚定在被点标注旁边：在控件右侧，放不下翻左侧；不超出视口；不压住保存按钮
      const place = function () {
        if (!m || !boxRef.current || !props.getAnchorRect) return
        const r = props.getAnchorRect()
        if (!r) return
        const bw = boxRef.current.offsetWidth || 360
        const bh = boxRef.current.offsetHeight || 300
        const gap = 10
        let left = r.right + gap
        if (left + bw > window.innerWidth - 8) left = r.left - bw - gap
        if (left < 8) left = 8
        let top = r.top
        if (top + bh > window.innerHeight - 8) top = window.innerHeight - bh - 8
        if (top < 8) top = 8
        const dock = document.querySelector('.dtp-save-dock')
        if (dock) {
          const fr = dock.getBoundingClientRect()
          if (left < fr.right && left + bw > fr.left && top < fr.bottom && top + bh > fr.top) {
            top = fr.top - bh - 8
            if (top < 8) { top = 8; left = Math.min(left, fr.left - bw - 8); if (left < 8) left = 8 }
          }
        }
        setPos(function (prev) { return prev && prev.left === left && prev.top === top ? prev : { left: left, top: top } })
      }
      useLayoutEffect(function () { place() })
      useEffect(function () {
        if (!m) return
        window.addEventListener('scroll', place, true)
        window.addEventListener('resize', place)
        return function () {
          window.removeEventListener('scroll', place, true)
          window.removeEventListener('resize', place)
        }
      }, [m && m.no, kept])

      if (!m) return null
      const typeLabel = kept ? '已保留' : (TYPE_LABEL[m.type] || m.type)
      return h('aside', {
        ref: boxRef,
        style: pos ? { left: pos.left + 'px', top: pos.top + 'px' } : { left: '8px', top: '8px', visibility: 'hidden' },
        className: 'dtp-detail', role: 'dialog', 'aria-modal': 'true', 'aria-label': '改动详情',
      },
        h('div', { className: 'dtp-detail-top' },
          h('strong', null, '改动详情'),
          h('button', { type: 'button', ref: closeRef, className: 'dtp-detail-close', 'aria-label': '关闭', onClick: props.onClose }, '×')),
        h('div', { className: 'dtp-detail-tagrow' },
          h('span', { className: 'dtp-detail-no ' + (kept ? 'dtp-bg-kept' : 'dtp-bg-' + m.type) }, String(m.no)),
          h('span', { className: 'dtp-detail-type ' + (kept ? 'dtp-fg-kept' : 'dtp-fg-' + m.type) }, typeLabel)),
        h('div', { className: 'dtp-detail-label' }, '原文'),
        h('p', { className: 'dtp-detail-text' }, m.original || ''),
        h('div', { className: 'dtp-detail-label' }, '原因'),
        h('p', { className: 'dtp-detail-reason' }, m.reason || ''),
        m.after ? h('div', { className: 'dtp-detail-after' },
          h('div', { className: 'dtp-detail-label' }, '改后'),
          h('p', { className: 'dtp-detail-text' }, m.after)) : null,
        m.where ? h('div', { className: 'dtp-detail-where' },
          h('div', { className: 'dtp-detail-label' }, '去处'),
          h('p', { className: 'dtp-detail-text' }, m.where)) : null,
        h('div', { className: 'dtp-detail-actions' },
          h('button', { type: 'button', className: 'dtp-keep-btn', 'aria-label': kept ? '取消保留' : '保留原文', onClick: props.onToggleKeep }, kept ? '取消保留' : '保留原文')))
    }

    // --------------------------------------------------------- compare page
    function ComparePage(props) {
      const recordId = props.recordId
      const [status, setStatus] = useState('loading')
      const [record, setRecord] = useState(null)
      const [pageIdx, setPageIdx] = useState(0)
      const [view, setView] = useState('split')
      const [filter, setFilter] = useState('all')
      const [activeNo, setActiveNo] = useState(null)
      const [detailNo, setDetailNo] = useState(null)
      const [hover, setHover] = useState(null)
      const [listCollapsed, setListCollapsed] = useState(false)
      const [keptMap, setKeptMap] = useState({})
      const [frameMarks, setFrameMarks] = useState({ key: '', nos: [] })
      const [savedKeptSig, setSavedKeptSig] = useState('')
      const [toast, setToast] = useState('')
      const [saving, setSaving] = useState(false)
      const beforeRef = useRef(null)
      const mainRef = useRef(null)
      const pagesScrollRef = useRef(null)
      const listScrollPosRef = useRef(0)
      const toastTimerRef = useRef(null)

      const load = useCallback(function () {
        setStatus('loading')
        api('get', { id: recordId }).then(function (d) {
          const rec = d.record || null
          setRecord(rec)
          setStatus('ready')
          const pgs = rec ? (rec.pages || []).filter(function (p) { return p.marks && p.marks.length > 0 }) : []
          const firstNo = pgs[0] && pgs[0].marks && pgs[0].marks[0] ? pgs[0].marks[0].no : null
          const init = {}
          ;(rec ? (rec.pages || []) : []).forEach(function (p, i) {
            if (Array.isArray(p.kept) && p.kept.length) {
              const mm = {}; p.kept.forEach(function (x) { mm[String(x)] = true }); init[String(i)] = mm
            }
          })
          setKeptMap(init); setSavedKeptSig(keptSignature(init))
          setPageIdx(0); setView('split'); setFilter('all'); setActiveNo(firstNo); setDetailNo(null); setHover(null)
          setListCollapsed(false); listScrollPosRef.current = 0
        }).catch(function () { setStatus('error') })
      }, [recordId])
      useEffect(function () { load() }, [load])

      useEffect(function () {
        if (!listCollapsed && pagesScrollRef.current) pagesScrollRef.current.scrollTop = listScrollPosRef.current
      }, [listCollapsed])

      useEffect(function () {
        return function () { if (toastTimerRef.current) clearTimeout(toastTimerRef.current) }
      }, [])

      const pages = useMemo(function () {
        if (!record) return []
        return (record.pages || []).filter(function (p) { return p.marks && p.marks.length > 0 })
      }, [record])

      const page = pages.length ? pages[Math.min(pageIdx, pages.length - 1)] : null
      const keptForPage = keptMap[String(pageIdx)] || {}
      const keptCount = page ? page.marks.filter(function (m) { return !!keptForPage[String(m.no)] }).length : 0
      const changeCount = page ? page.marks.length - keptCount : 0
      const dirty = keptSignature(keptMap) !== savedKeptSig

      const pageKey = pageIdx + ':' + (page ? page.name : '')
      const isFullDoc = !!(page && /<html[\s>]/i.test(page.before || ''))

      const annotatedHtml = useMemo(function () {
        if (!page || isFullDoc) return ''
        return annotateHtml(page.before || '', page.marks || [], keptForPage)
      }, [page, isFullDoc, keptMap, pageIdx])

      const afterHtml = useMemo(function () {
        if (!page) return ''
        return fillAfterHtml(page, keptForPage)
      }, [page, keptMap, pageIdx])

      const visibleNos = useMemo(function () {
        if (isFullDoc) {
          return new Set(frameMarks.key === pageKey ? frameMarks.nos.map(Number) : [])
        }
        return new Set((String(annotatedHtml).match(/data-mk-no="\d+"/g) || []).map(function (s) { return Number(s.replace(/[^0-9]/g, '')) }))
      }, [isFullDoc, annotatedHtml, frameMarks, pageKey])
      const codeMarks = page ? page.marks.filter(function (m) { return !visibleNos.has(Number(m.no)) }) : []

      const counts = useMemo(function () {
        const c = { all: page ? page.marks.length : 0 }
        TYPE_KEYS.forEach(function (t) { c[t] = 0 })
        c.kept = 0
        if (page) page.marks.forEach(function (m) {
          if (keptForPage[String(m.no)]) c.kept++
          else if (c[m.type] !== undefined) c[m.type]++
        })
        return c
      }, [page, keptMap, pageIdx])

      // 标注的高亮态：dangerouslySetInnerHTML 生成的 DOM 由这里按 activeNo 同步 .is-active
      useEffect(function () {
        const host = beforeRef.current
        if (!host) return
        if (isFullDoc) {
          try {
            const f = host.querySelector('iframe.dtp-frame')
            const d = f && f.contentDocument
            if (!d) return
            const els = d.querySelectorAll('.dtp-mk')
            for (let i = 0; i < els.length; i++) {
              const on = activeNo != null && Number(els[i].getAttribute('data-mk-no')) === activeNo
              els[i].classList.toggle('is-active', on)
            }
          } catch (e) {}
          return
        }
        const els = host.querySelectorAll('.dtp-mk')
        for (let i = 0; i < els.length; i++) {
          const on = activeNo != null && Number(els[i].getAttribute('data-mk-no')) === activeNo
          els[i].classList.toggle('is-active', on)
        }
      }, [activeNo, pageIdx, annotatedHtml, view, isFullDoc, frameMarks])

      const selectPage = useCallback(function (i) {
        setPageIdx(i); setFilter('all'); setActiveNo(null); setDetailNo(null); setHover(null)
        if (mainRef.current) mainRef.current.scrollTop = 0
        if (beforeRef.current) beforeRef.current.scrollTop = 0
      }, [])

      const activateMark = useCallback(function (no) {
        setActiveNo(no); setDetailNo(no)
        requestAnimationFrame(function () {
          const host = beforeRef.current
          let el = host && host.querySelector('[data-mk-no="' + no + '"]')
          if (!el && host) {
            try {
              const f = host.querySelector('iframe.dtp-frame')
              const d = f && f.contentDocument
              el = d && d.querySelector('[data-mk-no="' + no + '"]')
            } catch (e) {}
          }
          if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'center' }) } catch (e) {} }
        })
      }, [])

      const toggleList = useCallback(function () {
        if (!listCollapsed && pagesScrollRef.current) listScrollPosRef.current = pagesScrollRef.current.scrollTop
        setListCollapsed(function (v) { return !v })
      }, [listCollapsed])

      const toggleKeep = useCallback(function (no) {
        setKeptMap(function (prev) {
          const next = Object.assign({}, prev)
          const k = String(pageIdx)
          const cur = Object.assign({}, next[k] || {})
          if (cur[String(no)]) delete cur[String(no)]
          else cur[String(no)] = true
          if (Object.keys(cur).length) next[k] = cur
          else delete next[k]
          return next
        })
      }, [pageIdx])

      const flash = function (text) {
        setToast(text)
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
        toastTimerRef.current = setTimeout(function () { setToast('') }, 1200)
      }

      const doSave = function () {
        if (!dirty || saving) return
        setSaving(true)
        const payload = (record.pages || []).map(function (p, i) {
          const mm = keptMap[String(i)] || {}
          return { index: i, name: p.name, kept: Object.keys(mm).map(Number).sort(function (a, b) { return a - b }) }
        })
        api('saveKeep', { id: recordId, pages: payload }).then(function () {
          setSavedKeptSig(keptSignature(keptMap)); setSaving(false); flash('已保存')
        }).catch(function () { setSaving(false); flash('保存失败，请重试') })
      }

      const leaveToConversation = function () {
        if (dirty && !window.confirm('有未保存的修改，确定离开吗？')) return
        try { if (clientCtx && clientCtx.layout) clientCtx.layout.selectPanel('conversation') } catch (e) {}
      }

      useEffect(function () {
        if (!dirty) return
        const onBeforeUnload = function (e) { e.preventDefault(); e.returnValue = '' }
        window.addEventListener('beforeunload', onBeforeUnload)
        return function () { window.removeEventListener('beforeunload', onBeforeUnload) }
      }, [dirty])

      if (status === 'loading') return h(SkeletonPage)
      if (status === 'error') return h(ErrorView, { onRetry: load })
      if (!record) return h(ErrorView, { onRetry: load })

      if (!page) {
        return h('div', { className: 'dtp-root' },
          h('header', { className: 'dtp-topbar' },
            h('div', { className: 'dtp-topbar-left' },
              h('button', {
                type: 'button', className: 'dtp-backbtn dtp-backchat', 'aria-label': '返回', title: '返回',
                onClick: leaveToConversation,
              },
                h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }, h('path', { d: 'M9.5 3.5 5 8l4.5 4.5' })),
                '返回'),
              h('h1', { className: 'dtp-title' }, '删繁')),
            h('span', { className: 'dtp-summary' }, '本页没有改动')))
      }

      const totalPages = record.pages ? record.pages.length : 0
      let totalMarks = 0
      ;(record.pages || []).forEach(function (p) { totalMarks += (p.marks || []).length })

      const chipTypes = ['all'].concat(TYPE_KEYS.filter(function (t) { return counts[t] > 0 }))
      if (counts.kept > 0) chipTypes.push('kept')
      const chipLabel = function (k) { return k === 'all' ? '全部' : (k === 'kept' ? '已保留' : TYPE_LABEL[k]) }
      const changeList = page.marks.filter(function (m) {
        if (filter === 'all') return true
        if (filter === 'kept') return !!keptForPage[String(m.no)]
        return !keptForPage[String(m.no)] && m.type === filter
      })
      const detailMark = detailNo != null ? page.marks.find(function (m) { return m.no === detailNo }) : null
      const getDetailAnchor = function () {
        if (detailNo == null) return null
        if (isFullDoc && beforeRef.current) {
          const f = beforeRef.current.querySelector('iframe.dtp-frame')
          try {
            if (f && f.contentDocument) {
              const fe = f.contentDocument.querySelector('[data-mk-no="' + detailNo + '"]')
              if (fe) {
                const fr = f.getBoundingClientRect(); const r = fe.getBoundingClientRect()
                return { left: fr.left + r.left, right: fr.left + r.right, top: fr.top + r.top, bottom: fr.top + r.bottom }
              }
            }
          } catch (e) {}
        }
        const el = beforeRef.current && beforeRef.current.querySelector('[data-mk-no="' + detailNo + '"]')
        if (el) return el.getBoundingClientRect()
        if (mainRef.current) {
          const ce = mainRef.current.querySelector('.dtp-code-block[data-code-no="' + detailNo + '"]')
          if (ce) return ce.getBoundingClientRect()
        }
        return null
      }

      const onBeforeClick = function (e) {
        const t = e.target && e.target.closest ? e.target.closest('[data-mk-no]') : null
        if (t) activateMark(Number(t.getAttribute('data-mk-no')))
      }
      const onBeforeKeyDown = function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          const t = e.target && e.target.closest ? e.target.closest('[data-mk-no]') : null
          if (t) { e.preventDefault(); activateMark(Number(t.getAttribute('data-mk-no'))) }
        }
      }
      const onBeforeMouseOver = function (e) {
        const t = e.target && e.target.closest ? e.target.closest('[data-mk-no]') : null
        if (!t) return
        const no = Number(t.getAttribute('data-mk-no'))
        const m = page.marks.find(function (x) { return x.no === no })
        if (!m) return
        const r = t.getBoundingClientRect()
        const kept = !!keptForPage[String(no)]
        setHover({ text: m.no + ' · ' + (kept ? '已保留' : (TYPE_LABEL[m.type] || m.type)) + ' · ' + String(m.original || '').length + ' 字' + (kept ? ' · 已保留' : ''), left: Math.max(4, r.left), top: Math.max(4, r.top - 26) })
      }
      const onBeforeMouseOut = function (e) {
        const t = e.target && e.target.closest ? e.target.closest('[data-mk-no]') : null
        if (t) setHover(null)
      }

      return h('div', { className: 'dtp-root' },
        h('header', { className: 'dtp-topbar' },
          h('div', { className: 'dtp-topbar-left' },
            h('button', {
              type: 'button', className: 'dtp-backbtn dtp-backchat', 'aria-label': '返回', title: '返回',
              onClick: leaveToConversation,
            },
              h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }, h('path', { d: 'M9.5 3.5 5 8l4.5 4.5' })),
              '返回'),
            h('h1', { className: 'dtp-title' }, '删繁'),
            h('span', { className: 'dtp-time' }, fmtTime(record.time))),
          h('div', { className: 'dtp-summary' },
            h('b', null, String(totalPages)), ' 个页面 · 共 ', h('b', null, String(totalMarks)), ' 处标注')),

        h('div', { className: 'dtp-layout' },
          h('aside', { className: 'dtp-pages' + (listCollapsed ? ' is-collapsed' : '') },
            h('div', { className: 'dtp-pages-head' },
              h('span', { className: 'dtp-pages-title' }, '页面 · ' + pages.length),
              h('button', {
                type: 'button', className: 'dtp-pages-toggle',
                'aria-label': listCollapsed ? '展开页面列表' : '收起页面列表',
                'aria-expanded': listCollapsed ? 'false' : 'true',
                title: listCollapsed ? '展开页面列表' : '收起页面列表',
                onClick: toggleList,
              }, h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }, h('path', { d: 'M9.5 3.5 5 8l4.5 4.5' })))),
            h('div', { className: 'dtp-pages-scroll', role: 'listbox', 'aria-label': '页面列表', ref: pagesScrollRef },
              pages.map(function (p, i) {
                const kc = Object.keys(keptMap[String(i)] || {}).length
                return h('button', {
                  key: p.name + i,
                  type: 'button',
                  role: 'option',
                  'aria-selected': i === pageIdx ? 'true' : 'false',
                  className: 'dtp-page-item' + (i === pageIdx ? ' is-active' : ''),
                  onClick: function () { selectPage(i) },
                },
                  h('span', { className: 'dtp-pi-name' }, p.name),
                  h('span', { className: 'dtp-pi-num' }, String(p.marks.length - kc)))
              }))),

          h('main', { className: 'dtp-main', ref: mainRef },
            h('div', { className: 'dtp-page-head' },
              h('h2', { className: 'dtp-page-title' }, page.name),
              h('span', { className: 'dtp-page-pos' }, '第 ' + (pageIdx + 1) + ' / ' + pages.length + ' 页')),

            h('div', { className: 'dtp-toolbar' },
              h('div', { className: 'dtp-segmented', role: 'group', 'aria-label': '视图' },
                VIEW_OPTIONS.map(function (o) {
                  return h('button', {
                    key: o[0], type: 'button',
                    className: 'dtp-seg-btn' + (view === o[0] ? ' is-active' : ''),
                    'aria-pressed': view === o[0] ? 'true' : 'false',
                    onClick: function () { setView(o[0]) },
                  }, o[1])
                })),
              h('div', { className: 'dtp-legend', 'aria-label': '标注图例' },
                TYPE_KEYS.map(function (t) {
                  return h('span', { key: t, className: 'dtp-lg dtp-lg-' + t },
                    h('i', { className: 'dtp-lg-dot', 'aria-hidden': 'true' }), TYPE_LABEL[t])
                }))),

            h('div', { className: 'dtp-compare', 'data-mode': view },
              view !== 'after' ? h('section', { className: 'dtp-pane dtp-pane-before', 'aria-label': '优化前' },
                h('div', { className: 'dtp-pane-head' },
                  h('span', null, '优化前'),
                  h('span', { className: 'dtp-pane-count' }, page.marks.length + ' 处')),
                h('div', {
                  className: 'dtp-pane-scroll', ref: beforeRef,
                  onClick: onBeforeClick, onKeyDown: onBeforeKeyDown,
                  onMouseOver: onBeforeMouseOver, onMouseOut: onBeforeMouseOut,
                }, isFullDoc
                  ? h(DocFrame, {
                    html: page.before || '',
                    marks: page.marks || [],
                    keptMap: keptForPage,
                    onMarkClick: function (no) { activateMark(no) },
                    onAnnotated: function (nos) { setFrameMarks({ key: pageKey, nos: nos }) },
                  })
                  : h('div', { className: 'dtp-pane-html', dangerouslySetInnerHTML: { __html: annotatedHtml } })))
                : null,
              view === 'split' ? h('div', { className: 'dtp-compare-divider', role: 'separator', 'aria-orientation': 'vertical' }) : null,
              view !== 'before' ? h('section', { className: 'dtp-pane dtp-pane-after', 'aria-label': '优化后' },
                h('div', { className: 'dtp-pane-head' }, h('span', null, '优化后')),
                h('div', { className: 'dtp-pane-scroll' },
                  isFullDoc ? h(DocFrame, { html: afterHtml })
                    : h('div', { className: 'dtp-pane-html', dangerouslySetInnerHTML: { __html: afterHtml } })))
                : null),

            codeMarks.length ? h('section', { className: 'dtp-code-changes', 'aria-label': '源码改动' },
              h('h2', { className: 'dtp-code-title' }, '源码改动 ' + codeMarks.length + ' 处'),
              codeMarks.map(function (m) {
                return h('div', {
                  key: m.no, className: 'dtp-code-block', 'data-code-no': String(m.no),
                  role: 'button', tabIndex: 0, 'aria-label': '第 ' + m.no + ' 处，' + (TYPE_LABEL[m.type] || m.type) + '：源码',
                  onClick: function () { activateMark(m.no) },
                  onKeyDown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateMark(m.no) } },
                },
                  h('div', { className: 'dtp-code-top' },
                    h('span', { className: 'dtp-change-no' }, String(m.no)),
                    h('span', { className: 'dtp-change-type dtp-ct-' + m.type }, TYPE_LABEL[m.type] || m.type),
                    h('span', { className: 'dtp-code-tag' }, '源码')),
                  h('pre', { className: 'dtp-code-orig' }, m.original || ''),
                  m.after ? h('pre', { className: 'dtp-code-after' }, '改后：' + m.after) : null,
                  h('div', { className: 'dtp-code-reason' }, m.reason || ''))
              })) : null,

            h('section', { className: 'dtp-changes', 'aria-label': '改动清单' },
              h('div', { className: 'dtp-changes-head' },
                h('h2', { className: 'dtp-changes-title' }, '改动 ' + changeCount + ' 处',
                  keptCount > 0 ? h('span', { className: 'dtp-preserved-count' }, '已保留 ' + keptCount + ' 处') : null),
                h('div', { className: 'dtp-chips' }, chipTypes.map(function (k) {
                  return h('button', {
                    key: k, type: 'button',
                    className: 'dtp-chip' + (filter === k ? ' is-active' : ''),
                    'aria-pressed': filter === k ? 'true' : 'false',
                    onClick: function () { setFilter(k) },
                  }, chipLabel(k) + ' ' + counts[k])
                }))),
              h('ol', { className: 'dtp-change-list' }, changeList.map(function (m) {
                const mk = !!keptForPage[String(m.no)]
                const tk = mk ? 'kept' : m.type
                return h('li', { key: m.no },
                  h('button', {
                    type: 'button',
                    className: 'dtp-change-row' + (activeNo === m.no ? ' is-active' : ''),
                    'data-change-no': String(m.no),
                    onClick: function () { activateMark(m.no) },
                  },
                    h('span', { className: 'dtp-change-no' }, String(m.no)),
                    h('span', { className: 'dtp-change-type dtp-ct-' + tk }, mk ? '已保留' : (TYPE_LABEL[m.type] || m.type)),
                    h('span', { className: 'dtp-change-text' }, m.original || '')))
              })))),
        ),

        detailMark ? h(DetailPopover, {
          mark: detailMark,
          kept: !!keptForPage[String(detailMark.no)],
          onClose: function () { setDetailNo(null) },
          onToggleKeep: function () { toggleKeep(detailMark.no) },
          getAnchorRect: getDetailAnchor,
        }) : null,
        hover ? h('div', { className: 'dtp-tip', style: { left: hover.left + 'px', top: hover.top + 'px' } }, hover.text) : null,
        h('div', { className: 'dtp-save-dock' },
          dirty ? h('span', { className: 'dtp-save-msg' }, '有未保存的修改') : null,
          h('button', {
            type: 'button', className: 'dtp-save-fab' + (dirty ? ' is-dirty' : ''), disabled: !dirty || saving,
            'aria-label': '保存修改', onClick: doSave,
          }, saving ? '保存中…' : '保存修改')),
        toast ? h('div', { className: 'dtp-toast show', role: 'status', 'aria-live': 'polite' }, toast) : null)
    }

    // ------------------------------------------------------ 查看对比 turnTail
    function TurnTail(props) {
      const [items, setItems] = useState(null)
      const turnNo = props.turn && props.turn.turn
      useEffect(function () {
        let alive = true
        if (props.sessionId == null || turnNo == null) return
        api('forTurn', { sessionId: props.sessionId, turn: turnNo }).then(function (d) {
          if (alive) setItems(d.records || [])
        }).catch(function () { if (alive) setItems([]) })
        return function () { alive = false }
      }, [props.sessionId, turnNo])
      if (!items || !items.length) return null
      return h('div', { className: 'dtp-turn-tail' }, items.map(function (r) {
        return h('button', {
          key: r.id, type: 'button', className: 'dtp-view-compare',
          onClick: function () {
            setNav({ recordId: r.id })
            try { if (clientCtx && clientCtx.layout) clientCtx.layout.selectPanel('design-trim') } catch (e) {}
          },
        }, '查看对比')
      }))
    }

    // -------------------------------------------------------------- entries
    // 没有侧边栏入口；对比页由「查看对比」入口打开（setNav recordId）。
    // 直接打开/刷新后无 recordId 时，取最近一条记录（无记录 → 空态）。
    function DesignTrimPage() {
      const nav = useNav()
      const [fallbackId, setFallbackId] = useState(null)
      useEffect(function () {
        if (nav.recordId) return
        let alive = true
        api('list').then(function (d) {
          const first = (d.records || [])[0]
          if (alive && first) setFallbackId(first.id)
        }).catch(function () {})
        return function () { alive = false }
      }, [nav.recordId])
      const rid = nav.recordId || fallbackId
      if (!rid) return h(EmptyState)
      return h(ComparePage, { recordId: rid })
    }

    // ------------------------------------------------------------------ CSS
    const CSS = `
.dtp-root{height:100%;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base,#eef2f7);color:var(--dsw-alias-label-primary,#172033);font-size:14px;line-height:1.45;box-sizing:border-box}
.dtp-root *{box-sizing:border-box}
.dtp-root button{font:inherit;color:inherit}
.dtp-topbar{flex:0 0 auto;min-height:56px;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:0 20px;border-bottom:1px solid var(--dsw-alias-border-l1,#d9e1ec);background:var(--dsw-alias-bg-layer-1,#fff)}
.dtp-topbar-left{display:flex;align-items:baseline;gap:14px;min-width:0}
.dtp-backbtn{border:0;background:transparent;cursor:pointer;color:var(--dsw-alias-label-secondary,#5b6b82);font-size:12px;padding:4px 6px;border-radius:6px}
.dtp-backbtn:hover{background:var(--dsw-alias-bg-layer-2,#eef2f7);color:var(--dsw-alias-label-primary,#172033)}
.dtp-backchat{display:inline-flex;align-items:center;gap:3px;border:1px solid var(--dsw-alias-border-l1,#d9e1ec);background:var(--dsw-alias-bg-layer-1,#fff);padding:4px 9px 4px 6px;font-size:12.5px;line-height:1}
.dtp-backchat svg{width:14px;height:14px}
.dtp-title{margin:0;font-size:19px;letter-spacing:.2px;font-weight:700}
.dtp-time{color:var(--dsw-alias-label-secondary,#5b6b82);font-size:12px;font-variant-numeric:tabular-nums}
.dtp-summary{color:var(--dsw-alias-label-secondary,#5b6b82);font-size:12.5px;white-space:nowrap}
.dtp-summary b{color:var(--dsw-alias-label-primary,#172033);font-size:13px;font-weight:600}
.dtp-layout{flex:1 1 auto;min-height:0;display:flex}
.dtp-pages{flex:0 0 244px;width:244px;background:var(--dsw-alias-bg-layer-1,#fff);border-right:1px solid var(--dsw-alias-border-l1,#d9e1ec);display:flex;flex-direction:column;min-height:0;transition:flex-basis .15s,width .15s}
.dtp-pages.is-collapsed{flex:0 0 44px;width:44px}
.dtp-pages.is-collapsed .dtp-pages-head{justify-content:center;padding:14px 0 8px}
.dtp-pages.is-collapsed .dtp-pages-title,.dtp-pages.is-collapsed .dtp-pages-scroll{display:none}
.dtp-pages.is-collapsed .dtp-pages-toggle svg{transform:rotate(180deg)}
.dtp-pages-toggle{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary,#5b6b82);cursor:pointer;padding:0;flex:0 0 auto}
.dtp-pages-toggle:hover{background:var(--dsw-alias-bg-layer-2,#eef2f7);color:var(--dsw-alias-label-primary,#172033)}
.dtp-pages-toggle svg{width:14px;height:14px;transition:transform .15s}
.dtp-pages-head{flex:0 0 auto;padding:14px 16px 8px;color:var(--dsw-alias-label-secondary,#5b6b82);font-size:12px;letter-spacing:.3px;display:flex;align-items:center;justify-content:space-between;gap:6px}
.dtp-pages-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;padding:0 8px 14px}
.dtp-page-item{display:flex;align-items:center;justify-content:space-between;width:100%;padding:9px 10px 9px 12px;border:0;border-radius:8px;background:transparent;cursor:pointer;text-align:left;color:var(--dsw-alias-label-primary,#172033);font-size:13.5px}
.dtp-page-item:hover{background:var(--dsw-alias-bg-layer-2,#f1f5f9)}
.dtp-page-item.is-active{background:var(--dsw-alias-bg-layer-2,#e8f0ff);box-shadow:inset 3px 0 0 var(--dsw-alias-brand-primary,#2f6fed);font-weight:600}
.dtp-pi-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dtp-pi-num{font-size:11.5px;color:var(--dsw-alias-label-secondary,#5b6b82);font-variant-numeric:tabular-nums;flex:0 0 auto;margin-left:8px}
.dtp-page-item.is-active .dtp-pi-num{color:var(--dsw-alias-brand-primary,#2f6fed)}
.dtp-main{flex:1 1 auto;min-width:0;overflow-y:auto;padding:16px 22px 90px}
.dtp-page-head{display:flex;align-items:baseline;justify-content:space-between;margin-bottom:10px}
.dtp-page-title{margin:0;font-size:18px;font-weight:700}
.dtp-page-pos{color:var(--dsw-alias-label-secondary,#5b6b82);font-size:12px}
.dtp-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 12px}
.dtp-segmented{display:inline-flex;background:var(--dsw-alias-bg-layer-2,#dde5ef);border-radius:8px;padding:2px}
.dtp-seg-btn{border:0;background:transparent;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:12.5px;color:var(--dsw-alias-label-secondary,#5b6b82)}
.dtp-seg-btn.is-active{background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#172033);font-weight:600;box-shadow:0 1px 2px rgba(16,24,40,.12)}
.dtp-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5b6b82)}
.dtp-lg{display:inline-flex;align-items:center;gap:4px}
.dtp-lg-dot{display:inline-block;width:10px;height:10px;border-radius:2px}
.dtp-lg-delete .dtp-lg-dot{background:var(--dtp-red,#dc2626)}.dtp-lg-shorten .dtp-lg-dot{background:var(--dtp-amber,#c26a08)}.dtp-lg-move .dtp-lg-dot{background:var(--dtp-blue,#2563eb)}.dtp-lg-fix .dtp-lg-dot{background:var(--dtp-purple,#7c3aed)}
.dtp-compare{display:grid;grid-template-columns:minmax(0,1fr) 2px minmax(0,1fr);column-gap:16px;align-items:stretch}
.dtp-compare[data-mode="before"],.dtp-compare[data-mode="after"]{grid-template-columns:minmax(0,1fr);justify-items:center}
.dtp-compare[data-mode="before"] .dtp-pane,.dtp-compare[data-mode="after"] .dtp-pane{width:calc((100% - 34px)/2);max-width:100%}
.dtp-compare-divider{width:2px;align-self:stretch;background:var(--dsw-alias-border-l2,#aebccd);border-radius:1px}
.dtp-pane{background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,#d9e1ec);border-radius:10px;overflow:hidden;min-width:0}
.dtp-pane-head{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,#d9e1ec);font-size:12px;font-weight:700;letter-spacing:.2px}
.dtp-pane-before .dtp-pane-head{color:var(--dtp-red,#dc2626)}
.dtp-pane-after .dtp-pane-head{color:var(--dsw-alias-state-success-primary,#23633a)}
.dtp-pane-count{font-weight:400;font-size:11.5px}
.dtp-pane-scroll{padding:12px 12px 16px;max-height:60vh;overflow:auto}
.dtp-pane-html{font-size:12px;line-height:1.6}
.dtp-pane-html [data-rst]:empty{display:none}
.dtp-frame{width:100%;height:60vh;border:0;display:block;background:#fff}
.dtp-code-changes{margin-top:12px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,#d9e1ec);border-radius:10px;padding:10px 14px}
.dtp-code-title{margin:0 0 8px;font-size:13px;font-weight:700}
.dtp-code-block{padding:8px 10px;border:1.5px dashed var(--dsw-alias-state-error-primary,#dc2626);border-radius:8px;margin:6px 0;cursor:pointer;background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#dc2626) 5%,transparent)}
.dtp-code-top{display:flex;align-items:center;gap:8px;margin-bottom:4px}
.dtp-code-tag{font-size:10.5px;color:var(--dsw-alias-label-secondary,#5b6b82)}
.dtp-code-orig{margin:0;font-size:11.5px;line-height:1.5;white-space:pre-wrap;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
.dtp-code-after{margin:4px 0 0;font-size:11.5px;line-height:1.5;white-space:pre-wrap;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--dsw-alias-label-secondary,#475569)}
.dtp-code-reason{margin-top:4px;font-size:11px;color:var(--dsw-alias-label-secondary,#5b6b82)}

/* ---- 被优化页面的原始内容（原型 HTML 的 .mock 系列） ---- */
.dtp-pane-html .mock{font-size:12px;line-height:1.6}
.dtp-pane-html .mock-top{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #edf1f7;padding-bottom:6px;margin-bottom:8px}
.dtp-pane-html .mock-logo{font-weight:700;font-size:12.5px;color:#1e3a5f}
.dtp-pane-html .mock-user{color:#51617a;font-size:11.5px;margin-left:8px}
.dtp-pane-html .mock-titlebar{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px}
.dtp-pane-html .mock-title{font-size:18px;font-weight:700;line-height:1.3}
.dtp-pane-html .mock-meta{font-size:10.5px;color:#8a97aa}
.dtp-pane-html .mock-btn{border:1px solid #c9d6e8;background:#f7faff;border-radius:5px;padding:2px 8px;font-size:11px;color:#2a4a72}
.dtp-pane-html .mock-tabs{display:flex;align-items:center;gap:10px;padding:4px 0 6px;border-bottom:1px solid #edf1f7;margin-bottom:6px;color:#51617a}
.dtp-pane-html .mock-tab.on{font-weight:700;color:#1f4e8c;border-bottom:2px solid #2f6fed;padding-bottom:1px}
.dtp-pane-html .mock-banner{background:#fff7e6;border:1px solid #f2d8a0;border-radius:5px;padding:4px 8px;color:#7a5a14;font-size:11px;margin-bottom:8px}
.dtp-pane-html .mock-block{margin:0 0 12px}
.dtp-pane-html .mock-blockhead{display:flex;align-items:baseline;gap:8px;justify-content:space-between;margin-bottom:4px}
.dtp-pane-html .mock-htitle{font-weight:700;font-size:13px}
.dtp-pane-html .mock-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10.5px}
.dtp-pane-html .mock-table th{background:#f4f7fb;color:#5d6c82;font-weight:600;text-align:left;padding:4px 5px;border-bottom:1px solid #dce4ef;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dtp-pane-html .mock-table td{padding:4px 5px;border-bottom:1px solid #edf1f7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dtp-pane-html .mock-sub2{font-size:10.5px;color:#7a879a;margin-top:2px}
.dtp-pane-html .mock-pill{display:inline-block;border:1px solid #b9cbe8;background:#eef5ff;color:#1d4d8e;border-radius:999px;padding:0 6px;font-size:10px}
.dtp-pane-html .mock-extra{font-size:10.5px;color:#8a97aa;margin:3px 0 5px}
.dtp-pane-html .mock-alert{color:#b42318;background:#fef3f2;border:1px solid #fecdca;border-radius:5px;padding:4px 8px;font-size:11px;margin:5px 0}
.dtp-pane-html .mock-danger{color:#b42318;font-size:10.5px;margin-top:3px}
.dtp-pane-html .mock-tail{color:#8a97aa;font-size:11px;text-align:center;padding:4px 0}
.dtp-pane-html .mock-foot{color:#9aa7b8;font-size:10px;border-top:1px solid #edf1f7;margin-top:6px;padding-top:4px}
.dtp-pane-html .mock-formrow{display:flex;gap:8px;align-items:center;margin:3px 0;font-size:11px}
.dtp-pane-html .mock-input{border:1px solid #d6deea;border-radius:4px;height:20px;flex:1;background:#fff}

/* ---- 原位标注 ---- */
.dtp-mk{position:relative;display:inline;border:1.5px dashed var(--mk-color,#dc2626);background:color-mix(in srgb,var(--mk-color,#dc2626) 10%,transparent);border-radius:3px;padding:0 2px;cursor:pointer;color:inherit;outline-offset:2px}
.dtp-mk:hover{background:color-mix(in srgb,var(--mk-color,#dc2626) 18%,transparent)}
.dtp-mk.is-active{background:color-mix(in srgb,var(--mk-color,#dc2626) 24%,transparent);box-shadow:0 0 0 2px var(--mk-color,#dc2626)}
.dtp-mk:focus-visible{outline:2px solid var(--mk-color,#dc2626)}
.dtp-mk-delete{--mk-color:var(--dtp-red,#dc2626)}.dtp-mk-shorten{--mk-color:var(--dtp-amber,#c26a08)}.dtp-mk-move{--mk-color:var(--dtp-blue,#2563eb)}.dtp-mk-fix{--mk-color:var(--dtp-purple,#7c3aed)}
.dtp-mk-no{display:inline-block;min-width:13px;text-align:center;border-radius:8px;background:var(--mk-color,#dc2626);color:#fff;font-size:9px;font-weight:700;line-height:13px;padding:0 3px;margin-left:2px;vertical-align:1px}

/* ---- 改动清单 ---- */
.dtp-changes{margin-top:16px;background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,#d9e1ec);border-radius:10px;overflow:hidden}
.dtp-changes-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l1,#d9e1ec);flex-wrap:wrap}
.dtp-changes-title{margin:0;font-size:14px;font-weight:700}
.dtp-chips{display:flex;gap:4px;flex-wrap:wrap}
.dtp-chip{border:1px solid transparent;background:transparent;border-radius:999px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5b6b82);padding:3px 9px;cursor:pointer}
.dtp-chip:hover{background:var(--dsw-alias-bg-layer-2,#f1f5f9)}
.dtp-chip.is-active{background:var(--dsw-alias-bg-layer-2,#e8f0ff);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#2f6fed) 35%,transparent);color:var(--dsw-alias-brand-primary,#2f6fed);font-weight:600}
.dtp-change-list{list-style:none;margin:0;padding:4px 8px 6px}
.dtp-change-row{display:flex;align-items:center;gap:8px;width:100%;border:0;background:transparent;text-align:left;padding:6px 6px;border-radius:6px;cursor:pointer;font-size:12.5px}
.dtp-change-row:hover{background:var(--dsw-alias-bg-layer-2,#f4f8ff)}
.dtp-change-row.is-active{background:var(--dsw-alias-bg-layer-2,#e8f0ff)}
.dtp-change-no{flex:0 0 auto;display:inline-block;min-width:17px;height:17px;border-radius:9px;background:var(--dsw-alias-bg-layer-2,#e2e8f0);color:var(--dsw-alias-label-secondary,#334155);font-size:10px;font-weight:700;text-align:center;line-height:17px}
.dtp-change-type{flex:0 0 auto;border-radius:3px;padding:0 4px;font-size:10.5px;line-height:17px}
.dtp-ct-delete{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#dc2626) 16%,transparent);color:var(--dsw-alias-state-error-primary,#dc2626)}.dtp-ct-shorten{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#c26a08) 16%,transparent);color:var(--dsw-alias-state-warn-primary,#c26a08)}.dtp-ct-move{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2563eb) 16%,transparent);color:var(--dsw-alias-brand-primary,#2563eb)}.dtp-ct-fix{background:color-mix(in srgb,var(--dtp-purple,#7c3aed) 16%,transparent);color:var(--dtp-purple,#7c3aed)}
.dtp-change-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary,#334155)}

/* ---- 改动详情 ---- */
.dtp-detail{position:fixed;width:360px;max-width:calc(100vw - 48px);background:var(--dsw-alias-bg-overlay,#fff);border:1px solid var(--dsw-alias-border-l1,#d9e1ec);border-radius:12px;box-shadow:0 14px 40px rgba(16,24,40,.22);padding:14px 16px 16px;z-index:50}
.dtp-detail-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.dtp-detail-top strong{font-size:13px}
.dtp-detail-close{border:0;background:transparent;font-size:18px;line-height:1;color:var(--dsw-alias-label-secondary,#5b6b82);cursor:pointer;padding:0 4px}
.dtp-detail-tagrow{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.dtp-detail-no{display:inline-flex;min-width:20px;height:20px;border-radius:10px;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700}
.dtp-bg-delete{background:#dc2626}.dtp-bg-shorten{background:#c26a08}.dtp-bg-move{background:#2563eb}.dtp-bg-fix{background:#7c3aed}.dtp-bg-kept{background:#64748b}
.dtp-fg-delete{color:#dc2626}.dtp-fg-shorten{color:#c26a08}.dtp-fg-move{color:#2563eb}.dtp-fg-fix{color:#7c3aed}.dtp-fg-kept{color:#64748b}
.dtp-mk-preserved{--mk-color:#64748b;border-style:solid;background:#eef2f6}
.dtp-mk-kept{display:inline-block;margin-left:3px;padding:0 3px;border-radius:3px;background:#e2e8f0;color:#475569;font-size:9px;font-weight:700;line-height:13px}
.dtp-ct-kept{background:#e2e8f0;color:#475569}
.dtp-detail-type{font-size:12px;font-weight:700}
.dtp-detail-label{font-size:11px;color:var(--dsw-alias-label-secondary,#5b6b82);margin:8px 0 2px}
.dtp-detail-text{margin:0;font-size:12.5px;line-height:1.6;white-space:pre-wrap}
.dtp-detail-reason{margin:0;font-size:12.5px;line-height:1.6}
.dtp-detail-actions{margin-top:12px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1,#e8edf5)}
.dtp-keep-btn{border:1px solid var(--dsw-alias-brand-primary,#2f6fed);background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-brand-primary,#2f6fed);border-radius:6px;padding:5px 10px;font-size:12.5px;cursor:pointer}
.dtp-keep-btn:hover{background:var(--dsw-alias-bg-layer-2,#eef4ff)}
.dtp-preserved-count{font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-secondary,#5b6b82);margin-left:6px}

/* ---- 状态 / 骨架 ---- */
.dtp-state{height:100%;min-height:320px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center}
.dtp-state-title{margin:0;font-size:15px;color:var(--dsw-alias-label-primary,#172033)}
.dtp-empty-note{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary,#5b6b82)}
.dtp-btn{border:1px solid var(--dsw-alias-border-l2,#c9d6e8);background:var(--dsw-alias-bg-layer-1,#fff);border-radius:8px;padding:6px 12px;cursor:pointer;font-size:13px}
.dtp-btn:hover{background:var(--dsw-alias-bg-layer-2,#f1f5f9)}
.dtp-skel-line,.dtp-skel-row,.dtp-skel-block,.dtp-skel-pane{background:var(--dsw-alias-bg-layer-2,#eef2f7);border-radius:6px;animation:dtp-pulse 1.4s ease-in-out infinite}
.dtp-skel-line{display:inline-block;height:12px;width:120px}.dtp-skel-line.is-time{width:110px}.dtp-skel-line.is-summary{width:160px}
.dtp-skel-row{height:28px;margin:4px 8px}
.dtp-skel-block{height:28px;margin-bottom:12px}.dtp-skel-block.is-title{width:200px;height:22px}.dtp-skel-block.is-toolbar{width:320px}.dtp-skel-block.is-list{height:140px;margin-top:16px}
.dtp-skel-pane{height:320px;border-radius:10px}
.dtp-compare.is-split{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@keyframes dtp-pulse{0%,100%{opacity:.55}50%{opacity:1}}

/* ---- 本轮回复末尾 / 查看对比 ---- */
.dtp-turn-tail{display:flex;gap:8px;margin-top:8px}
.dtp-view-compare{border:1px solid var(--dsw-alias-border-l2,#c9d6e8);background:var(--dsw-alias-bg-layer-1,#fff);border-radius:8px;padding:4px 12px;cursor:pointer;font-size:12.5px;color:var(--dsw-alias-brand-primary,#2f6fed);font-weight:600}
.dtp-view-compare:hover{background:var(--dsw-alias-bg-layer-2,#eef5ff)}

/* ---- tooltip ---- */
.dtp-save-dock{position:fixed;right:24px;bottom:24px;z-index:70;display:flex;align-items:center;gap:10px}
.dtp-save-msg{font-size:12px;color:var(--dsw-alias-label-secondary,#5b6b82);background:var(--dsw-alias-bg-overlay,#fff);padding:4px 8px;border-radius:5px}
.dtp-save-fab{border:0;border-radius:999px;padding:11px 18px;font-size:13px;font-weight:700;background:#cbd5e1;color:#475569;box-shadow:0 4px 14px rgba(16,24,40,.16);cursor:not-allowed;transition:background .15s,box-shadow .15s,transform .15s}
.dtp-save-fab:disabled{cursor:not-allowed}
.dtp-save-fab.is-dirty{background:var(--dsw-alias-brand-primary,#2f6fed);color:#fff;cursor:pointer;box-shadow:0 8px 24px rgba(47,111,237,.4);transform:translateY(-1px)}
.dtp-toast{position:fixed;left:50%;top:14px;transform:translateX(-50%);background:var(--dsw-alias-bg-overlay,#111827);color:var(--dsw-alias-label-primary,#fff);border:1px solid var(--dsw-alias-border-l1,#334155);font-size:12px;padding:6px 12px;border-radius:6px;z-index:120;opacity:0;transition:opacity .15s;pointer-events:none}
.dtp-toast.show{opacity:1}
.dtp-tip{position:fixed;z-index:99;background:var(--dsw-alias-bg-overlay,#111827);color:var(--dsw-alias-label-primary,#fff);border:1px solid var(--dsw-alias-border-l1,#334155);font-size:11px;padding:3px 7px;border-radius:4px;pointer-events:none;max-width:360px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`

    // ---------------------------------------------------------------- apply
    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        clientCtx = ctx
        ctx.effect(function () {
          const style = document.createElement('style')
          style.setAttribute('data-plugin', 'dsh-design-trim')
          style.textContent = CSS
          document.head.append(style)
          return function () { style.remove() }
        }, 'design-trim: styles')

        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: 'design-trim' }, DesignTrimPage)
        })
        ctx.slots.inject('conversation.chat.turnTail', function () {
          return ctx.slots.register({ name: 'conversation.chat.turnTail', id: 'design-trim-compare', order: 30 }, TurnTail)
        })
      },
    }
  },
})
