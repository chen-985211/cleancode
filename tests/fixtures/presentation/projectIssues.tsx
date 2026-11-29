import '../../../src/platform/renderer-bootstrap/renderer.css'
import '../../../src/presentation/app-shell/shell/AppShell.css'
import { createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { TooltipProvider } from '../../../src/presentation/shared/components/Tooltip'
import { AppShellProjectArea } from '../../../src/presentation/app-shell/shell/project-sidebar/AppShellProjectArea'
import {
  createExpectedAppError,
  serializeAppError
} from '../../../src/shared-kernel/application/errors/AppError'
import { createWorkbenchSnapshot } from './appShellFixtures'

const workbench = createWorkbenchSnapshot('/fixture/issues', 'issues', { gitBranch: 'main' })
const repository = { name: 'fixture/issues', defaultBranch: 'main' }
const disabled = new URLSearchParams(location.search).has('disabled')
document.documentElement.dataset.theme = 'light'

const api = {
  getWorkspaceExternalOpenCapabilities: async () => ({ vscode: { available: false } }),
  listProjectIssues: async () => {
    if (disabled)
      throw serializeAppError(
        createExpectedAppError('GITHUB_ISSUES_DISABLED', 'Issues disabled', {
          repository: repository.name
        })
      )
    return {
      repository,
      issues: [
        {
          id: 'I_42',
          repository: repository.name,
          number: 42,
          title: 'Fix terminal resizing',
          url: 'https://github.com/fixture/issues/issues/42',
          state: 'OPEN' as const,
          body: '',
          labels: ['bug'],
          assignees: []
        }
      ],
      hasMore: false
    }
  }
} satisfies Partial<NonNullable<Window['cleancode']>>
Object.defineProperty(window, 'cleancode', { configurable: true, value: api })
const noop = () => undefined
createRoot(document.getElementById('root')!).render(
  <I18nProvider initialLocale="zh-CN">
    <TooltipProvider>
      <div className="app-shell">
        <AppShellProjectArea
          workbenches={[workbench]}
          currentWorkbench={workbench}
          isDesktopRuntime
          isCollapsed={false}
          toggleRef={createRef<HTMLButtonElement>()}
          motion={{ titlebarRef: noop, sidebarRef: noop }}
          toggleTooltip="折叠侧边栏"
          onToggle={noop}
          onAddProject={noop}
          onArchiveBranchWorkspace={noop}
          onCheckoutMainBranch={noop}
          onCreateBranchWorkspace={noop}
          onRemoveProject={noop}
          onReorderProject={noop}
          onSelectWorkspace={noop}
          onCreateIssueWorkspace={async () => false}
          onProjectChanged={noop}
        />
      </div>
    </TooltipProvider>
  </I18nProvider>
)
