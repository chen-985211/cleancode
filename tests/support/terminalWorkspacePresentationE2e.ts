import type { Locator, Page } from 'playwright'

interface TerminalTarget {
  readonly kind: 'agent' | 'terminal'
  readonly sessionId: string
  readonly expectProjectedTheme?: boolean
}

interface SwitchMeasurement {
  feedbackMs: number
  latencyMs: number
  handoffFrames: number
  blankFrames: number
  sampledFrames: number
  blankReasons: string[]
  completed: boolean
}

declare global {
  interface Window {
    terminalSwitchMeasurement: SwitchMeasurement
  }
}

/** Watch the handoff from the click, then sample 20 frames of the target, including any flicker. */
export async function armTerminalWorkspaceMeasurement(
  button: Locator,
  targets: readonly TerminalTarget[],
  projectDirectory?: string
): Promise<void> {
  const selection = { terminals: targets, directory: projectDirectory }
  await button.evaluate((element, { terminals, directory }) => {
    const result: SwitchMeasurement = {
      feedbackMs: -1,
      latencyMs: -1,
      handoffFrames: 0,
      blankFrames: 0,
      sampledFrames: 0,
      blankReasons: [],
      completed: false
    }
    window.terminalSwitchMeasurement = result

    function painted(viewport: HTMLElement, xterm: HTMLElement) {
      if (
        viewport.dataset.terminalContentReady !== 'true' ||
        !xterm.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
        getComputedStyle(xterm).opacity !== '1'
      )
        return false
      const box = xterm.getBoundingClientRect()
      return (
        box.width > 0 &&
        box.height > 0 &&
        box.right > 0 &&
        box.bottom > 0 &&
        box.left < innerWidth &&
        box.top < innerHeight
      )
    }

    // Capture only the visible source, never the parked or pre-rendering surfaces.
    const sessionOf = (viewport: HTMLElement) =>
      viewport.dataset.agentTerminalSessionId ?? viewport.dataset.terminalAttachedSessionId
    const outgoing = [
      ...document.querySelectorAll<HTMLElement>('.agent-terminal-viewport, .terminal-viewport')
    ].flatMap((viewport) => {
      const xterm = viewport.querySelector<HTMLElement>('.xterm')
      const session = sessionOf(viewport)
      return session && xterm && painted(viewport, xterm) ? [{ viewport, xterm, session }] : []
    })
    const missingTarget = ({ kind, sessionId, expectProjectedTheme }: TerminalTarget) => {
      const selector =
        kind === 'agent'
          ? '.agent-terminal-viewport[data-agent-terminal-session-id'
          : '.terminal-viewport[data-terminal-attached-session-id'
      const viewport = document.querySelector<HTMLElement>(
        `${selector}="${CSS.escape(sessionId)}"]`
      )
      const xterm = viewport?.querySelector<HTMLElement>('.xterm')
      if (!viewport || !xterm) return [`${sessionId}: no ${viewport ? 'xterm' : 'viewport'}`]
      if (!painted(viewport, xterm)) return [sessionId + ': content not visible or not ready']
      const input = xterm.querySelector('textarea:enabled:not([readonly])')
      if (
        !input ||
        input.closest('[inert]') ||
        !input.checkVisibility({ checkVisibilityCSS: true })
      )
        return [sessionId + ': terminal input unavailable']
      if (expectProjectedTheme && viewport.parentElement?.dataset.terminalProjected !== 'true')
        return [sessionId + ': target theme has not been painted']
      return []
    }
    element.addEventListener(
      'click',
      (event) => {
        const startedAt = event.timeStamp
        const frameTasks = new MessageChannel()
        frameTasks.port1.onmessage = () => {
          const elapsed = performance.now() - startedAt
          const selected = element.matches(
            directory ? '[aria-pressed="true"]' : '[aria-current="page"]'
          )
          if (selected && result.feedbackMs < 0) result.feedbackMs = elapsed
          const committed =
            selected &&
            (!directory || document.querySelector('.status-path')?.textContent === directory)
          let missing: string[] = []
          if (committed || result.sampledFrames > 0) {
            result.sampledFrames++
            missing = committed
              ? terminals.flatMap(missingTarget)
              : ['lost target selection or path']
            if (!missing.length && result.latencyMs < 0) result.latencyMs = elapsed
          } else {
            result.handoffFrames++
            // A workspace may legitimately start empty. A live rotation must keep
            // either the previous canvas or the incoming terminals visible.
            const retained =
              outgoing.length > 0 &&
              outgoing.every(
                ({ viewport, xterm, session }) =>
                  sessionOf(viewport) === session &&
                  viewport.contains(xterm) &&
                  painted(viewport, xterm)
              )
            if (!retained && (directory || outgoing.length))
              missing = terminals.flatMap(missingTarget)
          }
          if (missing.length) {
            result.blankFrames++
            result.blankReasons.push(...missing)
          }
          if (result.sampledFrames >= 20 || elapsed >= 5000) {
            result.completed = true
            frameTasks.port1.close()
            frameTasks.port2.close()
          } else requestAnimationFrame(() => frameTasks.port2.postMessage(null))
        }
        // Read after this frame's xterm rendering callbacks have all run.
        requestAnimationFrame(() => frameTasks.port2.postMessage(null))
      },
      { capture: true, once: true }
    )
  }, selection)
}

export async function readTerminalWorkspaceMeasurement(page: Page): Promise<SwitchMeasurement> {
  await page.waitForFunction(() => window.terminalSwitchMeasurement?.completed)
  return page.evaluate(() => window.terminalSwitchMeasurement)
}
