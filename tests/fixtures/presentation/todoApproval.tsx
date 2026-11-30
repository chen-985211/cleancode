import { createRoot } from 'react-dom/client'
import '../../../src/platform/renderer-bootstrap/renderer.css'
import '../../../src/presentation/app-shell/shell/AppShell.css'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { AgentToolApprovalCard } from '../../../src/presentation/app-shell/workbench/nodes/agent/AgentToolApprovalCard'
import { minimumAgentConsoleSize } from '../../../src/presentation/app-shell/projections/agentConsoleFlowNode'
import { resolveAgentApprovalPresentation } from '../../../src/presentation/app-shell/projections/agentApprovalPresentation'
import {
  applyEffectiveTheme,
  systemDarkThemeQuery
} from '../../../src/presentation/app-shell/app-features/settings/themePreference'

declare global {
  interface Window {
    todoApprovalDecision?: 'approve' | 'reject' | 'dismiss'
  }
}
applyEffectiveTheme(window.matchMedia(systemDarkThemeQuery).matches ? 'dark' : 'light')

const locale = location.search.includes('en') ? 'en' : 'zh-CN'
const rows = Array.from({ length: 60 }, (_, i) => ({
  id: '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
  text:
    i === 0
      ? ''
      : locale === 'en'
        ? 'Check task ' +
          (i + 1) +
          ' across workspaces and verify that its attachments stay in order'
        : '检查第 ' + (i + 1) + ' 条待办在各工作区中的状态，并核对附件顺序',
  ...(i === 0 && { imageCount: 2 })
}))
const presentation = resolveAgentApprovalPresentation(
  {
    agentId: 'a',
    approvalId: 'review',
    projectDirectory: '/p',
    workspaceId: 'w',
    sessionId: 's',
    toolName: 'todo_merge',
    summary: 'Merge',
    target: { kind: 'todo_merge', rows }
  },
  null
)
function choose(decision: Window['todoApprovalDecision']) {
  window.todoApprovalDecision = decision
}
createRoot(document.getElementById('root')!).render(
  <I18nProvider initialLocale={locale}>
    <div className="agent-console-node" style={minimumAgentConsoleSize}>
      <div className="agent-console">
        <header className="agent-console__header" style={{ minHeight: 36 }}>
          Agent
        </header>
        <AgentToolApprovalCard
          presentation={presentation}
          queueCount={0}
          onApprove={() => choose('approve')}
          onReject={() => choose('reject')}
          onDismiss={() => choose('dismiss')}
          onLocate={() => undefined}
        />
        <div className="agent-console__terminal-shell" />
      </div>
    </div>
  </I18nProvider>
)
