import { useElectronComponentWindow } from '../../support/electronComponentWindow'
import {
  armTerminalWorkspaceMeasurement,
  readTerminalWorkspaceMeasurement
} from '../../support/terminalWorkspacePresentationE2e'

const host = useElectronComponentWindow()

async function startSwitch() {
  const { page } = host
  await page.setContent(`
    <button aria-pressed="false">Next</button><span class="status-path">previous</span>
    <main>
      <div class="agent-terminal-viewport" data-agent-terminal-session-id="old"
           data-terminal-content-ready="true">
        <div class="xterm" style="height:80px"><textarea></textarea></div>
      </div>
    </main>`)
  const tab = page.getByRole('button')
  await armTerminalWorkspaceMeasurement(tab, [{ kind: 'agent', sessionId: 'new' }], 'next')
  return { page, tab }
}

it.each(['retained', 'incoming', 'hidden', 'transparent', 'unrelated'])(
  'checks the outgoing canvas before the path changes when it is %s',
  async (outgoing) => {
    const { page, tab } = await startSwitch()
    await tab.evaluate((button, state) => {
      button.addEventListener('click', () => {
        button.setAttribute('aria-pressed', 'true')
        const stage = document.querySelector('main')!
        if (state === 'hidden') stage.style.display = 'none'
        if (state === 'transparent') stage.style.opacity = '0'
        if (state === 'incoming') stage.querySelector('div')!.dataset.agentTerminalSessionId = 'new'
        if (state === 'unrelated')
          stage.querySelector('div')!.dataset.agentTerminalSessionId = 'other'
      })
    }, outgoing)
    await tab.click()
    // Hold the path back until the observer has actually sampled the handoff.
    await page.waitForFunction(() => window.terminalSwitchMeasurement.feedbackMs >= 0)
    await page.evaluate(() => {
      const stage = document.querySelector('main')!
      stage.removeAttribute('style')
      stage.querySelector('div')!.dataset.agentTerminalSessionId = 'new'
      document.querySelector('.status-path')!.textContent = 'next'
    })
    const sample = await readTerminalWorkspaceMeasurement(page)
    expect(sample.handoffFrames).toBeGreaterThan(0)
    expect(sample.blankFrames).toBe(
      ['retained', 'incoming'].includes(outgoing) ? 0 : sample.handoffFrames
    )
    expect(sample.latencyMs).toBeGreaterThan(sample.feedbackMs)
    expect(sample.sampledFrames).toBe(20)
  }
)

it.each(['visible', 'opacity', 'visibility', 'zero-width', 'inert', 'readonly'])(
  'only counts a visible, writable target as ready (%s)',
  async (state) => {
    const { page, tab } = await startSwitch()
    await tab.evaluate((button, mode) => {
      button.addEventListener('click', () => {
        button.setAttribute('aria-pressed', 'true')
        document.querySelector('.status-path')!.textContent = 'next'
        const stage = document.querySelector('main')!
        stage.querySelector('div')!.dataset.agentTerminalSessionId = 'new'
        if (mode === 'opacity') stage.style.opacity = '0'
        if (mode === 'visibility') stage.style.visibility = 'hidden'
        if (mode === 'zero-width') stage.style.width = '0'
        if (mode === 'inert') stage.inert = true
        if (mode === 'readonly') stage.querySelector('textarea')!.readOnly = true
      })
    }, state)
    await tab.click()
    const sample = await readTerminalWorkspaceMeasurement(page)
    expect(sample.sampledFrames).toBe(20)
    expect(sample.blankFrames).toBe(state === 'visible' ? 0 : 20)
    expect(sample.latencyMs >= 0).toBe(state === 'visible')
  }
)
