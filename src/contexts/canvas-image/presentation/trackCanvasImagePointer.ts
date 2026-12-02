export function trackCanvasImagePointer(
  canvas: HTMLCanvasElement,
  start: PointerEvent,
  update: (event: PointerEvent) => void,
  end: (interrupted: boolean) => void
) {
  const { pointerId, pointerType } = start
  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  const capture = () => {
    try {
      canvas.setPointerCapture(pointerId)
    } catch (error) {
      // A pointer that has already left the window may no longer be capturable.
      if (!(
        error instanceof DOMException &&
        (error.name === 'NotFoundError' || error.name === 'InvalidStateError')
      )) {
        listeners.abort()
        throw error
      }
    }
  }
  function finish(interrupted = false) {
    if (listeners.signal.aborted) return
    listeners.abort()
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
    end(interrupted)
  }
  const interrupt = () => finish(true)
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.isPrimary && event.button === 0 && event.pointerType === pointerType) finish()
    },
    options
  )
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerId !== pointerId) return
      if (event.buttons & 1) update(event)
      else finish(false)
    },
    options
  )
  window.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerId !== pointerId) return
      if (event.button === 0) {
        update(event)
        if (event.target !== canvas) consumeReleaseClick(pointerId)
      }
      finish(false)
    },
    options
  )
  window.addEventListener(
    'pointercancel',
    (event) => {
      if (event.pointerId === pointerId) interrupt()
    },
    options
  )
  window.addEventListener('blur', interrupt, { signal: listeners.signal })
  // Keep tracking this press if Chromium retargets it before the primary button is released.
  canvas.addEventListener(
    'lostpointercapture',
    (event) => {
      if (event.pointerId !== pointerId) return
      if (event.buttons & 1) capture()
    },
    options
  )
  capture()
  return { complete: () => finish(), interrupt }
}

// A stroke released over the pane can produce a click there after capture was lost.
// That click belongs to the stroke. The next press is always a new interaction.
function consumeReleaseClick(pointerId: number) {
  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  window.addEventListener(
    'click',
    (event) => {
      if (event.pointerId !== pointerId) return
      listeners.abort()
      event.preventDefault()
      event.stopPropagation()
    },
    options
  )
  window.addEventListener('pointerdown', () => listeners.abort(), options)
  window.addEventListener('blur', () => listeners.abort(), { signal: listeners.signal })
}
