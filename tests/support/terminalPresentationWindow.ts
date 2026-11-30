import type {} from '../fixtures/terminalIndexedGlyphs'
import { useElectronComponentWindow } from './electronComponentWindow'

export function useTerminalPresentationWindow() {
  const fixture = useElectronComponentWindow()
  beforeAll(async () => {
    // Preserve the real WebGL bitmap solely for the first-visible-frame pixel oracle.
    await fixture.page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        value(this: HTMLCanvasElement, kind: string, options?: Record<string, unknown>) {
          if (kind === 'webgl2' && location.search.includes('dom')) return null
          return Reflect.apply(getContext, this, [
            kind,
            kind === 'webgl2' ? { ...options, preserveDrawingBuffer: true } : options
          ])
        }
      })
    })
  }, 30_000)

  async function mountIndexedGlyphs(renderer: string, source: string, host = 'agent') {
    const params = new URLSearchParams({ renderer, source, host })
    await fixture.page.goto(`${fixture.baseUrl}tests/fixtures/terminalIndexedGlyphs.html?${params}`)
    await fixture.page.waitForFunction(() => Boolean(window.terminalIndexedFixture))
  }

  return {
    get page() {
      return fixture.page
    },
    mountIndexedGlyphs,
    get presentationUrl() {
      return fixture.baseUrl + 'tests/fixtures/terminalSurfacePresentation.html'
    }
  }
}
