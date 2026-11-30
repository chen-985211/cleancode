import { createRoot } from 'react-dom/client'
import '@xterm/xterm/css/xterm.css'
import '../../../src/platform/renderer-bootstrap/renderer.css'
import '../../../src/presentation/app-shell/shell/AppShell.css'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { AgentConsole } from '../../../src/presentation/app-shell/workbench/nodes/agent/AgentConsole'
import type {
  AgentToolApprovalController,
  AgentToolApprovalViewState
} from '../../../src/presentation/app-shell/workbench/nodes/agent/agentToolApprovalTypes'
import {
  createAgentConsoleFlowNode,
  minimumAgentConsoleSize
} from '../../../src/presentation/app-shell/projections/agentConsoleFlowNode'
import { activateWorkbenchNodeInput } from '../../../src/presentation/app-shell/workbench/creation/workbenchNodeInputActivation'
import { createTerminalRenderingServices } from '../../../src/presentation/app-shell/context-adapters/run/terminalRenderingWorkloadCoordinator'
import { TerminalSurfaceRegistryProvider } from '../../../src/contexts/run/presentation/components/TerminalSurfaceRegistryProvider'
import type { TerminalSnapshot } from '../../../src/contexts/run/application/dto/TerminalModelSnapshot'
import { codexProviderIcon } from '../../../src/contexts/agent/infrastructure/providers/shared/AgentProviderBrandIcons'
import {
  applyEffectiveTheme,
  systemDarkThemeQuery
} from '../../../src/presentation/app-shell/app-features/settings/themePreference'
import { createAgentSessionSnapshot, createWorkbenchSnapshot } from './appShellFixtures'

const params = new URLSearchParams(location.search)
const locale = params.has('en') ? 'en' : 'zh-CN'
const theme = window.matchMedia(systemDarkThemeQuery).matches ? 'dark' : 'light'
applyEffectiveTheme(theme)
const terminal = {
  id: 'preview-server',
  type: 'terminal' as const,
  name: params.has('long')
    ? 'Frontend preview for the shared component library and documentation site'
    : '删除审批测试',
  description: '前端开发服务器',
  launchCommand: 'pnpm dev',
  position: { x: 0, y: 0 },
  size: { width: 420, height: 300 }
}
const baseWorkbench = createWorkbenchSnapshot('/fixture', 'fixture')
const workbench = {
  ...baseWorkbench,
  graph: {
    ...baseWorkbench.graph,
    blocks: params.has('namesake')
      ? [terminal, { ...terminal, id: 'second-preview', position: { x: 500, y: 0 } }]
      : [terminal]
  }
}
const workspace = workbench.project.workspaces[0]!
const agent = {
  agentId: 'agent-1',
  providerId: 'codex',
  name: 'Agent 1',
  cleancodeMcpEnabled: true,
  workspaceId: workspace.workspaceId,
  projectId: workbench.project.id,
  layout: {
    position: { x: 0, y: 0 },
    size:
      params.has('pair') || params.has('wide')
        ? { width: 720, height: 420 }
        : minimumAgentConsoleSize
  }
}
const consoleProps = {
  agent,
  currentWorkbench: workbench,
  currentWorkspace: workspace,
  onGraphUpdated: () => undefined,
  onRename: async () => undefined,
  onRemove: async () => undefined,
  onMcpCapabilityChange: async () => undefined
}
const node = createAgentConsoleFlowNode({
  ...consoleProps,
  isSelected: false,
  onResize: async () => undefined
})
const registry = createTerminalRenderingServices(1).terminalSurfaceRegistry
const identity = {
  agentId: agent.agentId,
  blockId: agent.agentId,
  projectId: agent.projectId,
  workspaceId: workspace.workspaceId,
  sessionId: 'pty-1',
  runId: 'run-1',
  generation: 1,
  owner: { kind: 'agent' as const, id: agent.agentId }
}
const baseSession = createAgentSessionSnapshot({
  projectId: agent.projectId,
  projectDirectory: '/fixture',
  workspaceDirectory: '/fixture',
  terminalSourceTheme: theme
})
const session = {
  ...baseSession,
  runtime: {
    ...baseSession.runtime,
    terminal: { ...baseSession.runtime.terminal, viewIdentity: identity }
  }
}
const scope = {
  ...identity,
  projectDirectory: '/fixture',
  workspaceDirectory: '/fixture',
  gitBranch: null
}
const history =
  Array.from({ length: 90 }, (_, i) => 'Terminal output ' + (i + 1)).join('\r\n') + '\r\n> '
let dimensions = { columns: 80, rows: 24 }
let viewId = ''
let sequence = 1
const fixture = {
  draft: '',
  attachments: 0,
  decision: '',
  request: () => renderFixture(true),
  activateInput: () => activateWorkbenchNodeInput(node)
}
declare global {
  interface Window {
    todoApprovalFixture: typeof fixture
  }
}
window.todoApprovalFixture = fixture
Object.defineProperty(window, 'cleancode', {
  value: {
    listAgentProviders: async () => [
      {
        id: 'codex',
        displayName: 'Codex',
        icon: codexProviderIcon,
        capabilities: { cleancodeMcp: true }
      }
    ],
    inspectAgentProvider: async () => ({
      providerId: 'codex',
      status: 'installed',
      version: 'fixture'
    }),
    attachAgentSession: async (command: typeof dimensions) => {
      dimensions = { columns: command.columns, rows: command.rows }
      return session
    },
    resizeAgentSession: async (command: typeof dimensions) => {
      dimensions = { columns: command.columns, rows: command.rows }
    },
    attachTerminalView: async (command: { viewId: string }): Promise<TerminalSnapshot> => {
      fixture.attachments += 1
      viewId = command.viewId
      return {
        identity: scope,
        sequence,
        dimensions,
        content: history + fixture.draft,
        terminalSourceTheme: theme,
        title: '',
        transcript: '',
        workingDirectory: '/fixture',
        scrollbackRows: 1000,
        unicodeVersion: '11',
        restoreMarker: { viewId, sequence },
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
      }
    },
    detachTerminalView: async () => undefined,
    writeAgentSession: async ({ input }: { input: string }) => {
      fixture.draft += input
      registry.write({
        scope,
        sessionId: identity.sessionId,
        viewId,
        output: { sequence: ++sequence, data: input }
      })
    }
  }
})
const pair =
  locale === 'en'
    ? ['Optimize automatic updates', 'Test automatic updates']
    : ['优化自动更新', '测试自动更新']
const rows = params.has('pair')
  ? pair.map((text, i) => ({ id: String(i), text }))
  : Array.from({ length: 60 }, (_, i) => ({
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
const approval: AgentToolApprovalViewState = {
  phase: 'awaiting',
  request: {
    agentId: agent.agentId,
    approvalId: 'review',
    projectDirectory: '/fixture',
    workspaceId: workspace.workspaceId,
    sessionId: session.sessionId,
    ...(params.has('delete')
      ? {
          toolName: 'delete_block',
          summary: 'Remove terminal',
          target: { kind: 'terminal_block', blockId: terminal.id }
        }
      : {
          toolName: 'todo_merge',
          summary: 'Merge',
          target: {
            kind: 'todo_merge',
            rows,
            text: locale === 'en' ? 'Optimize and test automatic updates' : '优化并测试自动更新'
          }
        })
  }
}

const root = createRoot(document.getElementById('root')!)
function renderFixture(pending: boolean) {
  async function settle(decision: string) {
    fixture.decision = decision
    renderFixture(false)
  }
  const controller: AgentToolApprovalController = {
    approvals: pending ? [approval] : [],
    approve: () => settle('approve'),
    reject: () => settle('reject'),
    clearForAgent: () => renderFixture(false),
    dismiss: () => renderFixture(false),
    locate: () => undefined
  }
  root.render(
    <I18nProvider initialLocale={locale}>
      <TerminalSurfaceRegistryProvider registry={registry}>
        <div
          className="agent-console-node"
          data-agent-console-node={agent.agentId}
          style={agent.layout.size}
        >
          <AgentConsole {...consoleProps} approvalController={controller} />
        </div>
        {params.has('navigate') && <textarea aria-label="Other terminal" />}
      </TerminalSurfaceRegistryProvider>
    </I18nProvider>
  )
}
renderFixture(!params.has('pair'))
