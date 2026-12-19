/**
 * design-trim 优化对比页 —— Web Client 半部。
 *
 * 在 Web 页面里注册：
 *  - main[key=design-trim]                → 对比记录（时间倒序）→ 优化对比页
 *  - sidebar.panellist[id=design-trim]    → 侧边栏入口「design-trim」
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
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const TYPE_LABEL = { delete: '删除', shorten: '缩短', move: '挪动', fix: '修根因' }
    const TYPE_KEYS = ['delete', 'shorten', 'move', 'fix']
    const VIEW_OPTIONS = [
      ['split', '并排对比'],
      ['before', '仅看优化前'],
      ['after', '仅看优化后'],
    ]

    // ------------------------------------------------------------------ nav
    // 轻量模块内导航：对比记录 <-> 优化对比页。
    // 用户从「查看对比」/ 侧边栏 / 对比记录 列表进入时设置。
    const NAV = { view: 'records', recordId: null }
    const NAV_SUBS = new Set()
    function setNav(patch) {
      if (patch.view !== undefined) NAV.view = patch.view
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

    // ------------------------------------------------------- annotate HTML
    /**
     * 把「优化前」HTML 里的原文原位包成高亮标注。
     * 只改 DOM 结构（包 span），不改原文文本；找不到原文的标注跳过。
     */
    function annotateHtml(html, marks) {
      if (!html) return ''
      if (!marks || !marks.length) return html
      const host = document.createElement('div')
      host.innerHTML = html
      host.querySelectorAll('script,style,link,iframe,object,embed,meta').forEach(function (n) { n.remove() })
      const sorted = marks.slice().sort(function (a, b) { return a.no - b.no })
      for (let i = 0; i < sorted.length; i++) {
        const m = sorted[i]
        const text = String(m.original == null ? '' : m.original)
        if (!text) continue
        const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
          acceptNode: function (node) {
            const p = node.parentElement
            if (p && p.closest('.dtp-mk')) return NodeFilter.FILTER_REJECT
            return node.nodeValue && node.nodeValue.indexOf(text) >= 0 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
          },
        })
        const node = walker.nextNode()
        if (!node) continue
        const at = node.nodeValue.indexOf(text)
        let range
        try {
          range = document.createRange()
          range.setStart(node, at)
          range.setEnd(node, at + text.length)
        } catch (e) { continue }
        const span = document.createElement('span')
        const label = TYPE_LABEL[m.type] || m.type
        span.className = 'dtp-mk dtp-mk-' + m.type
        span.setAttribute('role', 'button')
        span.setAttribute('tabindex', '0')
        span.setAttribute('data-mk-no', String(m.no))
        span.setAttribute('data-mk-type', String(m.type))
        span.setAttribute('aria-label', '第 ' + m.no + ' 处，' + label + '：' + text)
        span.setAttribute('title', m.no + ' · ' + label + ' · ' + text.length + ' 字')
        try { range.surroundContents(span) } catch (e) { continue }
        const num = document.createElement('span')
        num.className = 'dtp-mk-no'
        num.textContent = String(m.no)
        span.appendChild(num)
      }
      return host.innerHTML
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
          h('div', { className: 'dtp-topbar-left' }, h('h1', { className: 'dtp-title' }, '优化对比'), h('span', { className: 'dtp-skel-line is-time' })),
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
          h('button', { type: 'button', className: 'dtp-btn', onClick: props.onRetry }, '重试'),
          props.onBack ? h('button', { type: 'button', className: 'dtp-btn', onClick: props.onBack }, '← 对比记录') : null))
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

    function RecordsSkeleton() {
      return h('div', { className: 'dtp-root dtp-records-root' },
        h('header', { className: 'dtp-records-head' }, h('h1', { className: 'dtp-title' }, '对比记录')),
        h('div', { className: 'dtp-record-list' }, [0, 1, 2].map(function (i) {
          return h('div', { key: i, className: 'dtp-skel-block is-record', 'aria-hidden': 'true' })
        })))
    }

    function RecordsPage() {
      const [state, setState] = useState({ status: 'loading', records: [] })
      const load = useCallback(function () {
        setState({ status: 'loading', records: [] })
        api('list').then(function (d) {
          setState({ status: 'ready', records: d.records || [] })
        }).catch(function () { setState({ status: 'error', records: [] }) })
      }, [])
      useEffect(function () { load() }, [load])

      if (state.status === 'loading') return h(RecordsSkeleton)
      if (state.status === 'error') return h(ErrorView, { onRetry: load })
      if (!state.records.length) {
        return h('div', { className: 'dtp-root dtp-records-root' }, h(EmptyState))
      }
      const recs = state.records.slice().sort(function (a, b) { return (b.time || 0) - (a.time || 0) })
      return h('div', { className: 'dtp-root dtp-records-root' },
        h('header', { className: 'dtp-records-head' }, h('h1', { className: 'dtp-title' }, '对比记录')),
        h('ul', { className: 'dtp-record-list' }, recs.map(function (r) {
          return h('li', { key: r.id },
            h('button', {
              type: 'button',
              className: 'dtp-record-item',
              onClick: function () { setNav({ view: 'compare', recordId: r.id }) },
            },
              h('span', { className: 'dtp-record-time' }, fmtTime(r.time)),
              h('span', { className: 'dtp-record-meta' }, r.pageCount + ' 个页面 · ' + r.markCount + ' 处标注'),
              h('span', { className: 'dtp-record-arrow', 'aria-hidden': 'true' }, '→')))
        })))
    }

    // ---------------------------------------------------------- detail card
    function DetailPopover(props) {
      const m = props.mark
      const closeRef = useRef(null)
      useEffect(function () {
        if (!m) return
        const onKey = function (e) { if (e.key === 'Escape') props.onClose() }
        window.addEventListener('keydown', onKey)
        if (closeRef.current && closeRef.current.focus) closeRef.current.focus()
        return function () { window.removeEventListener('keydown', onKey) }
      }, [m && m.no])
      if (!m) return null
      return h('aside', { className: 'dtp-detail', role: 'dialog', 'aria-modal': 'true', 'aria-label': '改动详情' },
        h('div', { className: 'dtp-detail-top' },
          h('strong', null, '改动详情'),
          h('button', { type: 'button', ref: closeRef, className: 'dtp-detail-close', 'aria-label': '关闭', onClick: props.onClose }, '×')),
        h('div', { className: 'dtp-detail-tagrow' },
          h('span', { className: 'dtp-detail-no dtp-bg-' + m.type }, String(m.no)),
          h('span', { className: 'dtp-detail-type dtp-fg-' + m.type }, TYPE_LABEL[m.type] || m.type)),
        h('div', { className: 'dtp-detail-label' }, '原文'),
        h('p', { className: 'dtp-detail-text' }, m.original || ''),
        h('div', { className: 'dtp-detail-label' }, '原因'),
        h('p', { className: 'dtp-detail-reason' }, m.reason || ''),
        m.after ? h('div', { className: 'dtp-detail-after' },
          h('div', { className: 'dtp-detail-label' }, '改后'),
          h('p', { className: 'dtp-detail-text' }, m.after)) : null,
        m.where ? h('div', { className: 'dtp-detail-where' },
          h('div', { className: 'dtp-detail-label' }, '去处'),
          h('p', { className: 'dtp-detail-text' }, m.where)) : null)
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
      const beforeRef = useRef(null)
      const mainRef = useRef(null)
      const pagesScrollRef = useRef(null)
      const listScrollPosRef = useRef(0)

      const load = useCallback(function () {
        setStatus('loading')
        api('get', { id: recordId }).then(function (d) {
          const rec = d.record || null
          setRecord(rec)
          setStatus('ready')
          const pgs = rec ? (rec.pages || []).filter(function (p) { return p.marks && p.marks.length > 0 }) : []
          const firstNo = pgs[0] && pgs[0].marks && pgs[0].marks[0] ? pgs[0].marks[0].no : null
          setPageIdx(0); setView('split'); setFilter('all'); setActiveNo(firstNo); setDetailNo(null); setHover(null)
          setListCollapsed(false); listScrollPosRef.current = 0
        }).catch(function () { setStatus('error') })
      }, [recordId])
      useEffect(function () { load() }, [load])

      useEffect(function () {
        if (!listCollapsed && pagesScrollRef.current) pagesScrollRef.current.scrollTop = listScrollPosRef.current
      }, [listCollapsed])

      const pages = useMemo(function () {
        if (!record) return []
        return (record.pages || []).filter(function (p) { return p.marks && p.marks.length > 0 })
      }, [record])

      const page = pages.length ? pages[Math.min(pageIdx, pages.length - 1)] : null
      const annotatedHtml = useMemo(function () {
        if (!page) return ''
        return annotateHtml(page.before || '', page.marks || [])
      }, [page])

      const counts = useMemo(function () {
        const c = { all: page ? page.marks.length : 0 }
        TYPE_KEYS.forEach(function (t) { c[t] = 0 })
        if (page) page.marks.forEach(function (m) { if (c[m.type] !== undefined) c[m.type]++ })
        return c
      }, [page])

      // 标注的高亮态：dangerouslySetInnerHTML 生成的 DOM 由这里按 activeNo 同步 .is-active
      useEffect(function () {
        const host = beforeRef.current
        if (!host) return
        const els = host.querySelectorAll('.dtp-mk')
        for (let i = 0; i < els.length; i++) {
          const on = activeNo != null && Number(els[i].getAttribute('data-mk-no')) === activeNo
          els[i].classList.toggle('is-active', on)
        }
      }, [activeNo, pageIdx, annotatedHtml, view])

      const selectPage = useCallback(function (i) {
        setPageIdx(i); setFilter('all'); setActiveNo(null); setDetailNo(null); setHover(null)
        if (mainRef.current) mainRef.current.scrollTop = 0
        if (beforeRef.current) beforeRef.current.scrollTop = 0
      }, [])

      const activateMark = useCallback(function (no) {
        setActiveNo(no); setDetailNo(no)
        requestAnimationFrame(function () {
          const el = beforeRef.current && beforeRef.current.querySelector('[data-mk-no="' + no + '"]')
          if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'center' }) } catch (e) {} }
        })
      }, [])

      const toggleList = useCallback(function () {
        if (!listCollapsed && pagesScrollRef.current) listScrollPosRef.current = pagesScrollRef.current.scrollTop
        setListCollapsed(function (v) { return !v })
      }, [listCollapsed])

      if (status === 'loading') return h(SkeletonPage)
      if (status === 'error') return h(ErrorView, { onRetry: load, onBack: function () { setNav({ view: 'records' }) } })
      if (!record) return h(ErrorView, { onRetry: load, onBack: function () { setNav({ view: 'records' }) } })

      if (!page) {
        return h('div', { className: 'dtp-root' },
          h('header', { className: 'dtp-topbar' },
            h('div', { className: 'dtp-topbar-left' },
              h('button', { type: 'button', className: 'dtp-backbtn', onClick: function () { setNav({ view: 'records' }) } }, '← 对比记录'),
              h('h1', { className: 'dtp-title' }, '优化对比')),
            h('span', { className: 'dtp-summary' }, '本页没有改动')))
      }

      const totalPages = record.pages ? record.pages.length : 0
      let totalMarks = 0
      ;(record.pages || []).forEach(function (p) { totalMarks += (p.marks || []).length })

      const chipTypes = ['all'].concat(TYPE_KEYS.filter(function (t) { return counts[t] > 0 }))
      const changeList = page.marks.filter(function (m) { return filter === 'all' || m.type === filter })
      const detailMark = detailNo != null ? page.marks.find(function (m) { return m.no === detailNo }) : null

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
        setHover({ text: m.no + ' · ' + (TYPE_LABEL[m.type] || m.type) + ' · ' + String(m.original || '').length + ' 字', left: Math.max(4, r.left), top: Math.max(4, r.top - 26) })
      }
      const onBeforeMouseOut = function (e) {
        const t = e.target && e.target.closest ? e.target.closest('[data-mk-no]') : null
        if (t) setHover(null)
      }

      return h('div', { className: 'dtp-root' },
        h('header', { className: 'dtp-topbar' },
          h('div', { className: 'dtp-topbar-left' },
            h('button', {
              type: 'button', className: 'dtp-backbtn dtp-backchat', 'aria-label': '返回对话', title: '返回对话',
              onClick: function () { try { if (clientCtx && clientCtx.layout) clientCtx.layout.selectPanel('conversation') } catch (e) {} },
            },
              h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }, h('path', { d: 'M9.5 3.5 5 8l4.5 4.5' })),
              '返回对话'),
            h('button', { type: 'button', className: 'dtp-backbtn', onClick: function () { setNav({ view: 'records' }) } }, '← 对比记录'),
            h('h1', { className: 'dtp-title' }, '优化对比'),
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
                return h('button', {
                  key: p.name + i,
                  type: 'button',
                  role: 'option',
                  'aria-selected': i === pageIdx ? 'true' : 'false',
                  className: 'dtp-page-item' + (i === pageIdx ? ' is-active' : ''),
                  onClick: function () { selectPage(i) },
                },
                  h('span', { className: 'dtp-pi-name' }, p.name),
                  h('span', { className: 'dtp-pi-num' }, String(p.marks.length)))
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
                }, h('div', { className: 'dtp-pane-html', dangerouslySetInnerHTML: { __html: annotatedHtml } })))
                : null,
              view === 'split' ? h('div', { className: 'dtp-compare-divider', role: 'separator', 'aria-orientation': 'vertical' }) : null,
              view !== 'before' ? h('section', { className: 'dtp-pane dtp-pane-after', 'aria-label': '优化后' },
                h('div', { className: 'dtp-pane-head' }, h('span', null, '优化后')),
                h('div', { className: 'dtp-pane-scroll' },
                  h('div', { className: 'dtp-pane-html', dangerouslySetInnerHTML: { __html: page.after || '' } })))
                : null),

            h('section', { className: 'dtp-changes', 'aria-label': '改动清单' },
              h('div', { className: 'dtp-changes-head' },
                h('h2', { className: 'dtp-changes-title' }, '改动 ' + page.marks.length + ' 处'),
                h('div', { className: 'dtp-chips' }, chipTypes.map(function (k) {
                  return h('button', {
                    key: k, type: 'button',
                    className: 'dtp-chip' + (filter === k ? ' is-active' : ''),
                    'aria-pressed': filter === k ? 'true' : 'false',
                    onClick: function () { setFilter(k) },
                  }, (k === 'all' ? '全部' : TYPE_LABEL[k]) + ' ' + counts[k])
                }))),
              h('ol', { className: 'dtp-change-list' }, changeList.map(function (m) {
                return h('li', { key: m.no },
                  h('button', {
                    type: 'button',
                    className: 'dtp-change-row' + (activeNo === m.no ? ' is-active' : ''),
                    'data-change-no': String(m.no),
                    onClick: function () { activateMark(m.no) },
                  },
                    h('span', { className: 'dtp-change-no' }, String(m.no)),
                    h('span', { className: 'dtp-change-type dtp-ct-' + m.type }, TYPE_LABEL[m.type] || m.type),
                    h('span', { className: 'dtp-change-text' }, m.original || '')))
              })))),

        detailMark ? h(DetailPopover, { mark: detailMark, onClose: function () { setDetailNo(null) } }) : null,
        hover ? h('div', { className: 'dtp-tip', style: { left: hover.left + 'px', top: hover.top + 'px' } }, hover.text) : null))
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
            setNav({ view: 'compare', recordId: r.id })
            try { if (clientCtx && clientCtx.layout) clientCtx.layout.selectPanel('design-trim') } catch (e) {}
          },
        }, '查看对比')
      }))
    }

    // -------------------------------------------------------------- entries
    function DesignTrimPage() {
      const nav = useNav()
      // 从别的面板再点侧边栏 design-trim 时，总是落「对比记录」列表，而不是上次看的对比页
      useEffect(function () { return function () { setNav({ view: 'records' }) } }, [])
      if (nav.view === 'compare' && nav.recordId) return h(ComparePage, { recordId: nav.recordId })
      return h(RecordsPage)
    }

    function SidebarIcon(props) {
      const s = props && props.size ? props.size : 20
      return h('svg', { viewBox: '0 0 24 24', width: s, height: s, fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M5 4h6v16H5z' }),
        h('path', { d: 'M13 4h6v16h-6z' }),
        h('path', { d: 'M5 9h6M13 9h6M5 15h6M13 15h6' }))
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
.dtp-compare[data-mode="before"],.dtp-compare[data-mode="after"]{grid-template-columns:1fr}
.dtp-compare-divider{width:2px;align-self:stretch;background:var(--dsw-alias-border-l2,#aebccd);border-radius:1px}
.dtp-pane{background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,#d9e1ec);border-radius:10px;overflow:hidden;min-width:0}
.dtp-pane-head{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,#d9e1ec);font-size:12px;font-weight:700;letter-spacing:.2px}
.dtp-pane-before .dtp-pane-head{color:var(--dtp-red,#dc2626)}
.dtp-pane-after .dtp-pane-head{color:var(--dsw-alias-state-success-primary,#23633a)}
.dtp-pane-count{font-weight:400;font-size:11.5px}
.dtp-pane-scroll{padding:12px 12px 16px;max-height:60vh;overflow:auto}
.dtp-pane-html{font-size:12px;line-height:1.6}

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
.dtp-detail{position:fixed;right:24px;bottom:24px;width:360px;max-width:calc(100vw - 48px);background:var(--dsw-alias-bg-overlay,#fff);border:1px solid var(--dsw-alias-border-l1,#d9e1ec);border-radius:12px;box-shadow:0 14px 40px rgba(16,24,40,.22);padding:14px 16px 16px;z-index:50}
.dtp-detail-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.dtp-detail-top strong{font-size:13px}
.dtp-detail-close{border:0;background:transparent;font-size:18px;line-height:1;color:var(--dsw-alias-label-secondary,#5b6b82);cursor:pointer;padding:0 4px}
.dtp-detail-tagrow{display:flex;align-items:center;gap:8px;margin-bottom:8px}
.dtp-detail-no{display:inline-flex;min-width:20px;height:20px;border-radius:10px;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700}
.dtp-bg-delete{background:#dc2626}.dtp-bg-shorten{background:#c26a08}.dtp-bg-move{background:#2563eb}.dtp-bg-fix{background:#7c3aed}
.dtp-fg-delete{color:#dc2626}.dtp-fg-shorten{color:#c26a08}.dtp-fg-move{color:#2563eb}.dtp-fg-fix{color:#7c3aed}
.dtp-detail-type{font-size:12px;font-weight:700}
.dtp-detail-label{font-size:11px;color:var(--dsw-alias-label-secondary,#5b6b82);margin:8px 0 2px}
.dtp-detail-text{margin:0;font-size:12.5px;line-height:1.6;white-space:pre-wrap}
.dtp-detail-reason{margin:0;font-size:12.5px;line-height:1.6}

/* ---- 状态 / 骨架 ---- */
.dtp-state{height:100%;min-height:320px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center}
.dtp-state-title{margin:0;font-size:15px;color:var(--dsw-alias-label-primary,#172033)}
.dtp-empty-note{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary,#5b6b82)}
.dtp-btn{border:1px solid var(--dsw-alias-border-l2,#c9d6e8);background:var(--dsw-alias-bg-layer-1,#fff);border-radius:8px;padding:6px 12px;cursor:pointer;font-size:13px}
.dtp-btn:hover{background:var(--dsw-alias-bg-layer-2,#f1f5f9)}
.dtp-skel-line,.dtp-skel-row,.dtp-skel-block,.dtp-skel-pane{background:var(--dsw-alias-bg-layer-2,#eef2f7);border-radius:6px;animation:dtp-pulse 1.4s ease-in-out infinite}
.dtp-skel-line{display:inline-block;height:12px;width:120px}.dtp-skel-line.is-time{width:110px}.dtp-skel-line.is-summary{width:160px}
.dtp-skel-row{height:28px;margin:4px 8px}
.dtp-skel-block{height:28px;margin-bottom:12px}.dtp-skel-block.is-record{height:44px;border-radius:10px;margin:8px 26px}.dtp-skel-block.is-title{width:200px;height:22px}.dtp-skel-block.is-toolbar{width:320px}.dtp-skel-block.is-list{height:140px;margin-top:16px}
.dtp-skel-pane{height:320px;border-radius:10px}
.dtp-compare.is-split{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@keyframes dtp-pulse{0%,100%{opacity:.55}50%{opacity:1}}

/* ---- 对比记录列表 ---- */
.dtp-records-root{overflow-y:auto}
.dtp-records-head{padding:22px 26px 0}
.dtp-record-list{list-style:none;margin:14px 26px;padding:0;display:flex;flex-direction:column;gap:8px}
.dtp-record-item{display:flex;align-items:center;gap:14px;width:100%;border:1px solid var(--dsw-alias-border-l1,#d9e1ec);background:var(--dsw-alias-bg-layer-1,#fff);border-radius:10px;padding:12px 14px;cursor:pointer;text-align:left;font-size:13px}
.dtp-record-item:hover{background:var(--dsw-alias-bg-layer-2,#f4f8ff)}
.dtp-record-time{font-variant-numeric:tabular-nums;font-weight:600}
.dtp-record-meta{color:var(--dsw-alias-label-secondary,#5b6b82);font-size:12px}
.dtp-record-arrow{margin-left:auto;color:var(--dsw-alias-label-secondary,#5b6b82)}

/* ---- 本轮回复末尾 / 查看对比 ---- */
.dtp-turn-tail{display:flex;gap:8px;margin-top:8px}
.dtp-view-compare{border:1px solid var(--dsw-alias-border-l2,#c9d6e8);background:var(--dsw-alias-bg-layer-1,#fff);border-radius:8px;padding:4px 12px;cursor:pointer;font-size:12.5px;color:var(--dsw-alias-brand-primary,#2f6fed);font-weight:600}
.dtp-view-compare:hover{background:var(--dsw-alias-bg-layer-2,#eef5ff)}

/* ---- tooltip ---- */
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
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({ name: 'sidebar.panellist', id: 'design-trim', order: 20, label: 'design-trim' }, SidebarIcon)
        })
        ctx.slots.inject('conversation.chat.turnTail', function () {
          return ctx.slots.register({ name: 'conversation.chat.turnTail', id: 'design-trim-compare', order: 30 }, TurnTail)
        })
      },
    }
  },
})
