import type { Locator } from 'playwright'
import { waitForTerminalDomText } from '../../support/terminalSelectionE2e'

describe('terminal DOM text readiness', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    { ready: false, visible: false, text: 'READY' },
    { ready: false, visible: true, text: 'READY' },
    { ready: true, visible: false, text: 'READY' },
    { ready: true, visible: true, text: 'loading' }
  ])(
    'waits for the same presented frame to contain the marker ($ready, $visible, $text)',
    async (state) => {
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => callback(0))
      let visible = state.visible
      const rows = {
        textContent: state.text,
        checkVisibility: ({ opacityProperty }: CheckVisibilityOptions) => opacityProperty && visible
      }
      const host = {
        dataset: {
          terminalRendererReady: 'true',
          terminalRenderer: 'dom',
          terminalContentReady: String(state.ready)
        },
        querySelector: () => rows
      }
      const viewport = {
        evaluate: async (callback: (el: typeof host, marker: string) => unknown, value: string) =>
          callback(host, value)
      } as unknown as Locator
      await expect(waitForTerminalDomText(viewport, 'READY', 0)).rejects.toThrow('Timed out')
      host.dataset.terminalContentReady = 'true'
      visible = true
      rows.textContent = 'READY'
      await expect(waitForTerminalDomText(viewport, 'READY', 0)).resolves.toBeUndefined()
    }
  )
})
