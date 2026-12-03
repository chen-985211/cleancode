/* global window, performance, requestAnimationFrame, cancelAnimationFrame, document, innerWidth, getComputedStyle, atob */
function initialize() {
  const audit = (window.__workbenchAudit = {
    terms: [],
    maps: [],
    callbacks: [],
    cap: 0,
    due: null
  })
  let nextId = 0
  const pending = new Map()
  audit.scheduler = {
    now: () => performance.now(),
    requestFrame(callback) {
      const id = ++nextId
      function paint(time) {
        if (audit.cap && audit.due !== null && time < audit.due - 1) {
          pending.set(id, requestAnimationFrame(paint))
          return
        }
        if (audit.cap) {
          const interval = 1000 / audit.cap
          audit.due = (audit.due ?? time) + interval
          if (audit.due < time + 1) audit.due = time + interval
        }
        pending.delete(id)
        audit.callbacks.push(time)
        callback(time)
      }
      pending.set(id, requestAnimationFrame(paint))
      return id
    },
    cancelFrame(id) {
      if (pending.has(id)) cancelAnimationFrame(pending.get(id))
      pending.delete(id)
    }
  }
}

async function toggle({ cap, reverse = false, expectDirectReversal }) {
  const audit = window.__workbenchAudit
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
  const button = document.querySelector('.project-sidebar-toggle')
  const panel = document.querySelector('.project-sidebar__motion-surface')
  const footer = document.querySelector('.app-shell__statusbar')
  const glass = document.querySelector('.canvas-statusbar-glass')
  const assert = (ok, why) => {
    if (!ok) throw Error(why)
  }
  const width = panel.clientWidth
  const opening = button.getAttribute('aria-expanded') === 'false'
  const target = opening !== reverse ? 'expanded' : 'collapsed'
  assert(width > 0, 'No sidebar surface')
  const canvasSurfaces = [
    '.react-flow',
    '.react-flow__viewport',
    '.workbench-canvas__center-motion-surface',
    '.canvas-minimap-panel'
  ].map((selector) => {
    const element = document.querySelector(selector)
    assert(element, 'Missing ' + selector)
    return element
  })
  const bounds = () =>
    canvasSurfaces.flatMap((element) => {
      const { x, y, width, height } = element.getBoundingClientRect()
      return [x, y, width, height]
    })
  const initialBounds = bounds()
  const initialFooter = footer.getBoundingClientRect()
  const leftGap = initialFooter.left - panel.getBoundingClientRect().right
  let canvasDriftPx = 0
  let footerErrorPx = 0
  const initialMaps = audit.maps.length
  audit.cap = cap
  audit.due = null
  audit.callbacks = []
  button.focus({ preventScroll: true })
  const start = performance.now()
  button.click()
  let reversed = false,
    t90 = null,
    done = null
  let previousReversalProgress = null
  const samples = []
  let thresholdFirstSeenAtEndpoint = false
  while (performance.now() - start < 8000) {
    const time = await frame()
    samples.push(time)
    const elapsed = performance.now() - start
    const bar = footer.getBoundingClientRect()
    canvasDriftPx = Math.max(
      canvasDriftPx,
      ...bounds().map((v, i) => Math.abs(v - initialBounds[i]))
    )
    footerErrorPx = Math.max(
      footerErrorPx,
      Math.abs(bar.right - initialFooter.right),
      Math.abs(bar.left - panel.getBoundingClientRect().right - leftGap)
    )
    const phase = panel.dataset.projectSidebarMotionState
    if (phase === target && (!reverse || reversed)) {
      done = elapsed
      if (!reverse && t90 === null) {
        // This is an observed upper bound. A busy compositor can skip every
        // intermediate sample past 90% and present the endpoint directly.
        t90 = elapsed
        thresholdFirstSeenAtEndpoint = true
      }
      break
    }
    const x = parseFloat(panel.style.transform.slice('translate3d('.length))
    if (!Number.isFinite(x)) continue
    const progress = opening ? 1 + x / width : -x / width
    if (t90 === null && progress >= 0.9) t90 = elapsed
    if (expectDirectReversal && previousReversalProgress !== null) {
      assert(
        progress <= previousReversalProgress + 0.00001,
        'Advanced in the old direction after reversal'
      )
      previousReversalProgress = progress
    }
    if (reverse && !reversed && progress >= 0.3) {
      previousReversalProgress = progress
      const before = panel.style.transform
      button.click()
      assert(panel.style.transform === before, 'Jump at reversal')
      reversed = true
    }
  }
  assert(
    done !== null && (reverse ? reversed : t90 !== null),
    'Toggle endpoint or timing missing: ' +
      JSON.stringify({
        target,
        reversed,
        t90,
        done,
        samples: samples.length,
        phase: panel.dataset.projectSidebarMotionState,
        expanded: button.getAttribute('aria-expanded')
      })
  )
  await frame()
  await frame()
  const rect = footer.getBoundingClientRect()
  assert(rect.right <= innerWidth + 1 && rect.left >= 0, 'Footer leaves viewport')
  if (getComputedStyle(glass).backdropFilter !== 'none') {
    const url = glass.querySelector('feImage').getAttribute('href')
    const header = Uint8Array.from(atob(url.split(',')[1]).slice(0, 24), (c) => c.charCodeAt(0))
    const png = new DataView(header.buffer)
    assert(
      png.getUint32(16) === glass.clientWidth && png.getUint32(20) === glass.clientHeight,
      'Final PNG does not match footer bounds'
    )
  }
  function summary(values) {
    const intervals = values
      .slice(1)
      .map((n, i) => n - values[i])
      .sort((a, b) => a - b)
    const p = (fraction) => intervals[Math.round((intervals.length - 1) * fraction)] ?? null
    return { n: values.length, median: p(0.5), p95: p(0.95) }
  }
  const maps = audit.maps.slice(initialMaps)
  return {
    cap,
    direction: opening ? 'open' : 'close',
    reverse,
    t90,
    canvasDriftPx,
    footerErrorPx,
    thresholdFirstSeenAtEndpoint,
    done,
    final: target,
    mapCount: maps.length,
    mapMs: maps.reduce((sum, m) => sum + m.ms, 0),
    raf: summary(samples),
    sidebarCallbacks: summary(audit.callbacks),
    filter: getComputedStyle(glass).backdropFilter === 'none' ? 'off' : 'on'
  }
}

function fixedClocks() {
  const rows = []
  for (const hz of [30, 60, 120])
    for (const opening of [true, false])
      for (const drop of [false, true]) {
        let now = 0,
          next = null,
          t90 = null,
          at100 = null,
          at200 = null
        const element = document.createElement('div')
        const motion = window.__workbenchAudit.createProjectSidebarMotionController({
          scheduler: {
            now: () => now,
            requestFrame: (cb) => {
              next = cb
              return 1
            },
            cancelFrame: () => {
              next = null
            }
          }
        })
        const elements = { sidebar: element, titlebar: null, spatial: null, center: null }
        const intent = (isCollapsed) =>
          motion.intentChanged(elements, { isCollapsed, expandedWidth: 280, reducedMotion: false })
        intent(opening)
        intent(!opening)
        let frame = 0
        while (next && frame < hz * 4) {
          now = (++frame * 1000) / hz
          if (drop && now > 100 && now < 200) continue
          const fn = next
          next = null
          fn(now)
          const x = parseFloat(element.style.transform.slice('translate3d('.length))
          const progress = next ? (opening ? 1 + x / 280 : -x / 280) : 1
          if (Math.abs(now - 100) < 0.001) at100 = progress
          if (Math.abs(now - 200) < 0.001) at200 = progress
          if (t90 === null && progress >= 0.9) t90 = now
        }
        const final = element.dataset.projectSidebarMotionState
        if (
          next ||
          final !== (opening ? 'expanded' : 'collapsed') ||
          at200 === null ||
          t90 === null
        )
          throw Error('Incorrect deterministic endpoint')
        motion.dispose()
        rows.push({ hz, direction: opening ? 'open' : 'close', drop, at100, at200, t90, done: now })
      }
  for (const row of rows) {
    if (
      Math.abs(row.at100 - rows[0].at100) > 0.00002 ||
      Math.abs(row.at200 - rows[0].at200) > 0.00002
    )
      throw Error('Clock-rate or missed-frame drift')
  }
  return rows
}

function graphTiming() {
  const project = window.__workbenchAudit.projectItems
  const ids = Array.from({ length: 160 }, (_, i) => 'terminal-' + i)
  const graph = {
    projectId: 'bench',
    workspaceId: 'bench',
    id: 'graph',
    terminalGroups: [],
    connections: [],
    blocks: ids.map((id) => ({ id }))
  }
  const nodes = ids.map((id) => ({
    id,
    type: 'terminal',
    position: { x: 0, y: 0 },
    width: 100,
    height: 50,
    data: {}
  }))
  const runs = []
  for (let run = 0; run < 13; run++) {
    nodes[0] = { ...nodes[0], position: { x: run + 1, y: -run - 1 } }
    const start = performance.now()
    const items = project(graph, nodes)
    const elapsed = performance.now() - start
    if (items.length !== 160 || items[0].position.y !== -run - 1)
      throw Error('Stale drag projection')
    if (run >= 3) runs.push(elapsed)
  }
  return runs
}

export { initialize, toggle, fixedClocks, graphTiming }
