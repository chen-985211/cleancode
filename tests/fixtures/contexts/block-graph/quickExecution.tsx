import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../../src/platform/renderer-bootstrap/renderer.css'
import '../../../../src/presentation/app-shell/shell/AppShell.css'
import { QuickExecutionBar } from '../../../../src/contexts/block-graph/presentation/components/QuickExecutionBar'
import { CanvasStatusbarGlass } from '../../../../src/presentation/app-shell/workbench/CanvasStatusbarGlass'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'
import { TooltipProvider } from '../../../../src/presentation/shared/components/Tooltip'
import { createGraph } from '../../presentation/workbenchCanvasContextMenuGraph'

declare global {
  interface Window {
    clearedQuickSlots: number[]
  }
}

window.clearedQuickSlots = []
const params = new URLSearchParams(location.search)
document.documentElement.dataset.theme = params.get('theme') ?? 'light'
const graph = createGraph()
const noop = () => undefined

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider initialLocale={params.get('locale') === 'en' ? 'en' : 'zh-CN'}>
      <TooltipProvider>
        <div className="app-shell">
          <section className="app-shell__workspace">
            <footer className="app-shell__statusbar">
              <div className="app-shell__statusbar-quick-execution">
                <QuickExecutionBar
                  graph={{
                    ...graph,
                    quickExecutionSlots: graph.quickExecutionSlots?.map((slot) =>
                      slot.number === 1
                        ? { ...slot, target: { type: 'terminal', terminalBlockId: 'standalone' } }
                        : slot
                    )
                  }}
                  onAdd={noop}
                  onClear={(number) => {
                    window.clearedQuickSlots.push(number)
                  }}
                  onExecute={noop}
                  onFocus={noop}
                  onReorder={noop}
                />
              </div>
              <CanvasStatusbarGlass />
            </footer>
          </section>
        </div>
      </TooltipProvider>
    </I18nProvider>
  </StrictMode>
)
