import '../../../src/platform/renderer-bootstrap/renderer.css'
import '../../../src/presentation/app-shell/shell/AppShell.css'
import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { ApplicationUpdateSnapshot } from '../../../src/platform/ipc/applicationUpdateChannels'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { TooltipProvider } from '../../../src/presentation/shared/components/Tooltip'
import { AppShellProjectArea } from '../../../src/presentation/app-shell/shell/project-sidebar/AppShellProjectArea'
import { CanvasStatusbar } from '../../../src/presentation/app-shell/workbench/WorkbenchCanvasStates'
import { ignoreAppNotifications } from '../../../src/presentation/shared/notifications/appNotifications'
import { ApplicationUpdateProvider } from '../../../src/presentation/app-shell/app-features/updates/ApplicationUpdateProvider'
import { AboutSettingsPane } from '../../../src/presentation/app-shell/app-features/settings/AboutSettingsPane'
import { useApplicationShortcuts } from '../../../src/presentation/app-shell/app-features/shortcuts/useApplicationShortcuts'
import { getDefaultApplicationShortcutBindings } from '../../../src/presentation/app-shell/app-features/shortcuts/applicationShortcuts'
import { ProjectRegistry } from '../../../src/contexts/project/domain/aggregates/ProjectRegistry'
import { createWorkbenchSnapshot } from './appShellFixtures'
import { SettingsHarness } from './SettingsHarness'

const query = new URLSearchParams(location.search)
document.documentElement.dataset.theme = query.get('theme') ?? 'light'
export type UpdateFixtureWindow = typeof window & {
  publishUpdate: (state: ApplicationUpdateSnapshot) => void
  readUpdate?: () => Promise<ApplicationUpdateSnapshot>
  checkUpdate: () => Promise<ApplicationUpdateSnapshot>
  downloadUpdate: (command: { version: string }) => Promise<ApplicationUpdateSnapshot>
  installUpdate: (command: { version: string }) => Promise<ApplicationUpdateSnapshot>
  applicationShortcutCalls: number
  promptChecksCompleted: number
  claimUpdatePrompt: (command: { readonly version: string }) => Promise<boolean>
}
const fixtureWindow = window as UpdateFixtureWindow
const listeners = new Set<(value: ApplicationUpdateSnapshot) => void>()
fixtureWindow.applicationShortcutCalls = 0
fixtureWindow.promptChecksCompleted = 0
fixtureWindow.publishUpdate = (value) => {
  for (const listener of listeners) listener(value)
}
window.cleancode = {
  listWorkspaceBaseBranches: async () => ({
    branches: ['refs/heads/main'],
    defaultBranch: 'refs/heads/main'
  }),
  getWorkspaceExternalOpenCapabilities: async () => ({ vscode: { available: false } }),
  getApplicationUpdate:
    fixtureWindow.readUpdate ??
    (async () => ({
      revision: 0,
      status: 'idle',
      version: null,
      percent: null
    })),
  claimApplicationUpdatePrompt: async (command: { readonly version: string }) => {
    const claimed = await fixtureWindow.claimUpdatePrompt(command)
    fixtureWindow.promptChecksCompleted += 1
    return claimed
  },
  checkApplicationUpdate: fixtureWindow.checkUpdate,
  downloadApplicationUpdate: fixtureWindow.downloadUpdate,
  installApplicationUpdate: fixtureWindow.installUpdate,
  onApplicationUpdateChanged: (listener: (value: ApplicationUpdateSnapshot) => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
} as unknown as NonNullable<Window['cleancode']>
const projectNames = query.getAll('projectName')
const sessionTitles = query.getAll('sessionTitle')
const linkedWorkspace = query.get('linkedWorkspace')
const initialWorkbenches = Array.from(
  { length: Number(query.get('projects') ?? 30) },
  (_, index) => {
    const workbench = createWorkbenchSnapshot(
      `/fixture/project-${index}`,
      projectNames[index] ?? `Project ${index}`,
      {
        workspaceId: linkedWorkspace ?? undefined,
        workspaceDirectory: linkedWorkspace ? `/fixture/worktree-${index}` : undefined,
        gitBranch: query.get('branch') ?? 'main'
      }
    )
    if (!query.has('sessions')) return workbench
    return {
      ...workbench,
      agents: Array.from({ length: Number(query.get('sessions')) }, (_, order) => ({
        projectId: workbench.project.id,
        workspaceId: workbench.graph.workspaceId,
        agentId: `agent-${index}-${order}`,
        name: `Agent ${index + 1}.${order + 1}`,
        conversationTitle: sessionTitles[order],
        providerId: 'codex',
        cleancodeMcpEnabled: false,
        layout: { position: { x: 0, y: 0 }, size: { width: 720, height: 460 } }
      }))
    }
  }
)
const noop = () => undefined
// This standalone fixture owns its root; the test disables Vite HMR.
// eslint-disable-next-line react-refresh/only-export-components
function Fixture() {
  const [workbenches, setWorkbenches] = useState(initialWorkbenches)
  const [currentWorkbench, setCurrentWorkbench] = useState(workbenches[0]!)
  const [collapsed, setCollapsed] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const platform = query.get('shortcutPlatform') === 'other' ? 'other' : 'mac'
  const recordShortcut = () => {
    fixtureWindow.applicationShortcutCalls += 1
  }
  useApplicationShortcuts({
    platform,
    bindings: getDefaultApplicationShortcutBindings(platform),
    actions: {
      selectCanvasNodeLeft: { enabled: true, run: recordShortcut },
      selectCanvasNodeRight: { enabled: true, run: recordShortcut },
      selectCanvasNodeUp: { enabled: true, run: recordShortcut },
      selectCanvasNodeDown: { enabled: true, run: recordShortcut },
      createTerminal: { enabled: true, run: recordShortcut },
      openSettings: { enabled: true, run: recordShortcut }
    }
  })
  return (
    <I18nProvider initialLocale={query.get('locale') === 'en' ? 'en' : 'zh-CN'}>
      <TooltipProvider>
        <ApplicationUpdateProvider>
          <div className={`app-shell${collapsed ? ' app-shell--sidebar-collapsed' : ''}`}>
            <AppShellProjectArea
              settings={<SettingsHarness platform={platform} />}
              workbenches={workbenches}
              currentWorkbench={currentWorkbench}
              isDesktopRuntime
              isCollapsed={collapsed}
              toggleRef={toggle}
              motion={{ titlebarRef: noop, sidebarRef: noop }}
              toggleTooltip="Toggle sidebar"
              onToggle={() => setCollapsed((value) => !value)}
              onAddProject={noop}
              onArchiveBranchWorkspace={noop}
              onCheckoutMainBranch={noop}
              onCreateBranchWorkspace={noop}
              onRemoveProject={noop}
              onReorderProject={(moved, before) => {
                const entries = new Map(workbenches.map((item) => [item.project.directory, item]))
                const registry = ProjectRegistry.fromSnapshot({
                  projectDirectories: [...entries.keys()]
                })
                const { projectDirectories } = registry
                  .moveProjectBefore(moved.project.directory, before)
                  .toSnapshot()
                setWorkbenches(projectDirectories.map((directory) => entries.get(directory)!))
              }}
              onSelectWorkspace={setCurrentWorkbench}
              onCreateIssueWorkspace={async () => false}
              onProjectChanged={noop}
            />
            <section className="app-shell__workspace">
              {query.has('about') && (
                <main
                  className="application-settings-content"
                  style={{ marginInlineStart: collapsed ? 0 : 'var(--cc-sidebar-expanded-width)' }}
                >
                  <AboutSettingsPane />
                </main>
              )}
              <CanvasStatusbar
                isDesktopRuntime
                terminalRuntimeAvailability={{
                  phase: 'ready',
                  epoch: 1,
                  errorCode: null,
                  retryable: false
                }}
                initialWorkbenchLoadPhase="ready"
                currentWorkbench={null}
                currentWorkspace={undefined}
                motionRef={(element) =>
                  element?.setAttribute(
                    'data-project-sidebar-motion-state',
                    collapsed ? 'collapsed' : 'expanded'
                  )
                }
                quickExecutionRef={noop}
                notifications={ignoreAppNotifications}
              />
            </section>
          </div>
        </ApplicationUpdateProvider>
      </TooltipProvider>
    </I18nProvider>
  )
}
createRoot(document.getElementById('root')!).render(<Fixture />)
