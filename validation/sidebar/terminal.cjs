async function addTerminals() {
  const b = window.__workbenchAudit,
    root = document.querySelector('.workbench-canvas__spatial-motion-surface')
  const no = () => {}
  if (!root || !b.registry) throw Error('Missing workbench host or surface registry')
  for (let i = 0; i < 4; i++) {
    const anchor = document.createElement('div')
    anchor.dataset.terminalBlockId = 'audit-' + i
    anchor.style.cssText =
      'position:absolute;z-index:3;overflow:hidden;background:#202020;width:360px;height:176px;left:' +
      (25 + (i % 2) * 392) +
      'px;top:' +
      (75 + Math.floor(i / 2) * 200) +
      'px;'
    const host = document.createElement('div')
    host.style.cssText = 'width:360px;height:176px;'
    anchor.append(host)
    root.append(anchor)
    const identity = {
      projectId: 'audit',
      workspaceId: 'audit',
      blockId: 'audit-' + i,
      sessionId: 's' + i,
      runId: 'r' + i,
      generation: 1,
      projectDirectory: '/fixture',
      workspaceDirectory: '/fixture',
      gitBranch: 'main'
    }
    const lease = b.registry.create(identity, () => b.createTerminalXtermSurface('dark'))
    let dims = { columns: 40, rows: 9 }
    lease.surface.attach({
      element: host,
      isResizeSuspended: false,
      onDimensionsChange: (d) => (dims = d),
      onInput: no,
      onOpenLink: no,
      onOpenSearch: no,
      onRestoreRequired: no,
      onSearchResultsChange: no
    })
    const state = await lease.surface.restore({
      identity,
      sequence: 1,
      content: 'ready\r\n'.repeat(12),
      dimensions: dims,
      scrollbackRows: 1000,
      unicodeVersion: '11',
      terminalSourceTheme: 'dark',
      title: '',
      transcript: '',
      workingDirectory: '/fixture',
      restoreMarker: { viewId: lease.viewId, sequence: 1 },
      modes: {
        applicationCursorKeysMode: false,
        applicationKeypadMode: false,
        bracketedPasteMode: false,
        insertMode: false,
        mouseTrackingMode: 'none',
        originMode: false,
        reverseWraparoundMode: false,
        sendFocusMode: false,
        synchronizedOutputMode: false,
        wraparoundMode: true
      }
    })
    if (state !== 'ready') throw Error('Terminal failed to restore: ' + state)
    b.terms.push({ anchor, host, lease, seq: 1 })
  }
}

async function sample({ moving, number }) {
  const audit = window.__workbenchAudit
  const toggle = document.querySelector('.project-sidebar-toggle')
  const panel = document.querySelector('.project-sidebar__motion-surface')
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
  toggle.focus({ preventScroll: true })
  const opening = toggle.getAttribute('aria-expanded') === 'false'
  const prior = opening ? 'collapsed' : 'expanded'
  const expectedEnd = moving ? (opening ? 'expanded' : 'collapsed') : prior
  const start = performance.now()
  if (moving) toggle.click()
  const readProgress = () => {
    const x = parseFloat(panel.style.transform.slice('translate3d('.length))
    return opening ? 1 + x / panel.clientWidth : -x / panel.clientWidth
  }
  while (performance.now() - start < 300 || (moving && readProgress() < 0.9)) {
    if (performance.now() - start > 4000) throw Error('Timed out before the log sample')
    await frame()
  }
  const phase = panel.dataset.projectSidebarMotionState
  if (moving ? phase !== (opening ? 'opening' : 'closing') : phase !== prior)
    throw Error('Wrong start phase: ' + phase)
  const progress = moving ? readProgress() : null
  const promises = []
  const markers = audit.terms.map((_, i) => 'audit-' + number + '-' + i)
  const time = performance.now()
  for (const [i, t] of audit.terms.entries()) {
    const s = t.lease.surface
    if (!s.isOutputSettled() || s.rasterTarget.getRasterPriority() !== 'visible')
      throw Error('Terminal not ready')
    promises.push(
      new Promise((resolve, reject) => {
        const off = s.onOutputSettled(() => {
          if (!s.isOutputSettled()) return
          const latency = performance.now() - time
          off()
          if (s.getTextBeforeCursor() !== markers[i])
            return reject(Error('The marker did not reach the xterm buffer'))
          resolve({ index: i, latency, phase: panel.dataset.projectSidebarMotionState })
        })
      })
    )
  }
  for (const [i, t] of audit.terms.entries())
    t.lease.surface.write({ sequence: ++t.seq, data: '\r\n' + markers[i] })
  let timeout
  let drained
  try {
    drained = await Promise.race([
      Promise.all(promises),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(Error('Terminal drain timeout')), 3500)
      })
    ])
  } finally {
    clearTimeout(timeout)
  }
  while (panel.dataset.projectSidebarMotionState !== expectedEnd) {
    if (performance.now() - start > 4000) throw Error('Sidebar endpoint timeout')
    await frame()
  }
  await frame()
  await frame()
  return {
    number,
    moving,
    direction: moving ? (opening ? 'open' : 'close') : prior,
    phase,
    progress,
    timeOfWrite: time - start,
    drained
  }
}

module.exports = { addTerminals, sample }
