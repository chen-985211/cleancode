import type { AgentMaintenanceSnapshot } from '../../contexts/agent/application/dto/AgentMaintenance'
import { isRegisteredApplicationErrorCode } from '../ipc/applicationErrorCatalog'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { release } from 'node:os'
import {
  desktopWindowChannels,
  supportsSnapLayouts,
  type DesktopWindowControlsApi,
  type DesktopWindowState
} from '../ipc/desktopWindowControls'

import {
  isSerializedAppError,
  type SerializedAppError
} from '../../shared-kernel/application/errors/AppError'
import type { IpcInvokeResult } from '../ipc/registerIpcHandler'
import {
  applicationQuitChannels,
  type ApplicationQuitConfirmationCommand,
  type ApplicationQuitRequest
} from '../ipc/applicationQuitChannels'
import { windowFullScreenStateChannels } from '../ipc/windowFullScreenStateChannels'
import {
  decodeMemoryPressure,
  memoryPressureChannel,
  type MemoryPressure
} from '../ipc/memoryPressure'
import { applicationDiagnosticsChannels } from '../ipc/applicationDiagnosticsChannels'
import { applicationRepositoryStarsChannel } from '../ipc/applicationRepositoryChannels'
import {
  applicationUpdateChannels,
  type ApplicationUpdateSnapshot
} from '../ipc/applicationUpdateChannels'

import type { DiagramApi } from '../../contexts/canvas-diagram/application/CanvasDiagrams'
import { diagramChannels } from '../ipc/diagramChannels'
import type { CanvasImageApi } from '../../contexts/canvas-image/application/CanvasImages'
import { canvasImageChannels } from '../ipc/canvasImageChannels'
import type { WorkspaceFilesApi } from '../../contexts/project/application/dto/WorkspaceFiles'
import type { WorkspaceGitApi } from '../../contexts/project/application/dto/WorkspaceGit'
import {
  workspaceFileChannels,
  workspaceGitChannels,
  type WorkspaceFileWatchEvent,
  type WorkspaceFileEditingState
} from '../ipc/workspaceFileChannels'
import { todoChannels } from '../ipc/todoChannels'
import type {
  TodoAgentPreparation,
  TodoAgentSource,
  TodoImage
} from '../../contexts/todo/application/ProjectTodos'

const todoFlushers = new Set<() => void>()
let prepareWorkspaceFileExit: (() => Promise<boolean>) | undefined
let pendingTodoWrites = 0
globalThis.window?.addEventListener('pagehide', () => {
  for (const flush of todoFlushers) flush()
  // Chromium does not await promises on pagehide. Wait only if this window has unacknowledged saves.
  if (pendingTodoWrites) unwrapIpcResult(ipcRenderer.sendSync(todoChannels.drain))
})

const desktopWindowControls: DesktopWindowControlsApi | undefined =
  process.platform === 'win32' || process.platform === 'linux'
    ? {
        perform: (action) => invokeCleancode<void>(desktopWindowChannels.perform, action),
        readState: () => invokeCleancode<DesktopWindowState>(desktopWindowChannels.readState),
        onStateChange: (listener) =>
          subscribeRendererEvent(desktopWindowChannels.stateChanged, listener),
        snap: supportsSnapLayouts(process.platform, release())
          ? {
              setBounds: (bounds) =>
                invokeCleancode<void>(desktopWindowChannels.setSnapBounds, bounds),
              onPointerChange: (listener) =>
                subscribeRendererEvent(desktopWindowChannels.snapPointerChanged, listener)
            }
          : undefined
      }
    : undefined

const cleancodeApi = {
  storage: {
    info: () => invokeCleancode('cleancode:storage-info'),
    usage: () => invokeCleancode('cleancode:storage-usage'),
    clear: () => invokeCleancode('cleancode:storage-clear', true)
  },

  preferences: {
    listBrowsers: () => invokeCleancode('cleancode:list-browsers'),
    selectBrowser: (path: string | null) => invokeCleancode('cleancode:select-browser', path),
    onBrowserFallback: (listener: () => void) =>
      subscribeRendererEvent('cleancode:browser-fallback', listener),
    listShells: () => invokeCleancode('cleancode:list-terminal-shells'),
    selectShell: (path: string | null) => invokeCleancode('cleancode:select-terminal-shell', path),
    onShellFallback: (listener: () => void) =>
      subscribeRendererEvent('cleancode:terminal-shell-fallback', listener),
    alert: (input: unknown) => invokeCleancode('cleancode:alert', input),
    read: () => invokeCleancode('cleancode:preferences-read'),
    update: (change: unknown) => invokeCleancode('cleancode:preferences-update', change)
  },
  desktopWindowControls,
  workspaceFileExit: {
    onEditingState: (listener: (state: WorkspaceFileEditingState) => void) =>
      subscribeRendererEvent(workspaceFileChannels.editingState, listener),
    onPrepare(listener: () => Promise<boolean>) {
      prepareWorkspaceFileExit = listener
      const stop = subscribeRendererEvent<string>(workspaceFileChannels.prepareExit, (id) => {
        const reply = (allow: boolean) =>
          invokeCleancode<void>(workspaceFileChannels.preparedExit, { id, allow })
        void Promise.resolve()
          .then(listener)
          .then(reply, () => reply(false))
          .catch(() => undefined)
      })
      return () => {
        stop()
        if (prepareWorkspaceFileExit === listener) prepareWorkspaceFileExit = undefined
      }
    },
    prepare: () => prepareWorkspaceFileExit?.() ?? Promise.resolve(true),
    finishUnload: (allow: boolean) =>
      invokeCleancode<void>(workspaceFileChannels.finishUnload, allow)
  },
  workspaceFiles: {
    setDraftPending: (target, pending) =>
      unwrapIpcResult<boolean>(
        ipcRenderer.sendSync(workspaceFileChannels.setDraftPending, { ...target, pending })
      ),
    watch: async (scope, notify) => {
      const id = crypto.randomUUID()
      const unsubscribe = subscribeRendererEvent<WorkspaceFileWatchEvent>(
        workspaceFileChannels.changed,
        (event) => {
          if (event.id === id) notify(event.changes)
        }
      )
      try {
        await invokeCleancode<void>(workspaceFileChannels.watch, { ...scope, id })
      } catch (error) {
        unsubscribe()
        throw error
      }
      return () => {
        unsubscribe()
        return invokeCleancode<void>(workspaceFileChannels.unwatch, id)
      }
    },
    list: (target) => invokeCleancode(workspaceFileChannels.list, target),
    search: (target) =>
      invokeCleancode(workspaceFileChannels.search, {
        ...target,
        requestId: target.requestId ?? crypto.randomUUID()
      }),
    cancelSearch: (id) => invokeCleancode<void>(workspaceFileChannels.cancelSearch, id),
    read: (target) => invokeCleancode(workspaceFileChannels.read, target),
    save: (target) => invokeCleancode(workspaceFileChannels.save, target)
  } satisfies WorkspaceFilesApi,
  workspaceGit: {
    overview: (target) => invokeCleancode(workspaceGitChannels.overview, target),
    history: (target) => invokeCleancode(workspaceGitChannels.history, target),
    commitFiles: (target) => invokeCleancode(workspaceGitChannels.commitFiles, target),
    diff: (target) => invokeCleancode(workspaceGitChannels.diff, target)
  } satisfies WorkspaceGitApi,
  canvasDiagrams: {
    restore: (scope) => invokeCleancode(diagramChannels.restore, scope),
    move: (command) => invokeCleancode(diagramChannels.move, command),
    remove: (target) => invokeCleancode(diagramChannels.remove, target),
    onChanged: (listener) => subscribeRendererEvent(diagramChannels.changed, listener)
  } satisfies DiagramApi,
  canvasImages: {
    list: (scope) => invokeCleancode(canvasImageChannels.list, scope),
    restore: (scope) => invokeCleancode(canvasImageChannels.restore, scope),
    read: (target) => invokeCleancode(canvasImageChannels.read, target),
    remove: (target) => invokeCleancode(canvasImageChannels.remove, target),
    create: (command) => invokeCleancode(canvasImageChannels.create, command),
    move: (command) => invokeCleancode(canvasImageChannels.move, command),
    edit: (command) => invokeCleancode(canvasImageChannels.edit, command)
  } satisfies CanvasImageApi,
  onTodoPageHide: (flush: () => void) => {
    todoFlushers.add(flush)
    return () => {
      todoFlushers.delete(flush)
    }
  },
  onTodosChanged: (listener: (projectId: string) => void) =>
    subscribeRendererEvent(todoChannels.changed, listener),
  listTodos: (projectId: string) => invokeCleancode(todoChannels.list, projectId),
  saveTodo: async (command: unknown) => {
    pendingTodoWrites++
    try {
      await invokeCleancode<void>(todoChannels.save, command)
    } finally {
      pendingTodoWrites--
    }
  },
  readTodoImage: (command: unknown) => invokeCleancode(todoChannels.image, command),
  prepareTodoForAgent: async ({ projectId, id, selection }: TodoAgentSource) => {
    const source = { projectId, id, selection }
    const prepare = (pngImages?: TodoImage[]) =>
      invokeCleancode<TodoAgentPreparation>(todoChannels.prepareForAgent, { ...source, pngImages })
    const original = await prepare()
    if (!original.imagesForPng) return original
    // Chromium also decodes older BMP and AVIF attachments that CLI image loaders may not accept.
    const canvas = document.createElement('canvas')
    const pngImages: TodoImage[] = []
    for (const { id, data } of original.imagesForPng) {
      const image = new Image()
      image.src = data
      await image.decode()
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Cannot prepare image attachment.')
      context.drawImage(image, 0, 0)
      pngImages.push({ id, data: canvas.toDataURL('image/png') })
    }
    const ready = await prepare(pngImages)
    if (ready.imagesForPng) throw new Error('To-do images changed during preparation.')
    return ready
  },
  appName: 'cleancode',
  getApplicationUpdate: () =>
    invokeCleancode<ApplicationUpdateSnapshot>(applicationUpdateChannels.get),
  checkApplicationUpdate: () =>
    invokeCleancode<ApplicationUpdateSnapshot>(applicationUpdateChannels.check),
  downloadApplicationUpdate: (command: { readonly version: string }) =>
    invokeCleancode<ApplicationUpdateSnapshot>(applicationUpdateChannels.download, command),
  installApplicationUpdate: (command: { readonly version: string }) =>
    invokeCleancode<ApplicationUpdateSnapshot>(applicationUpdateChannels.install, command),
  claimApplicationUpdatePrompt: (command: { readonly version: string }) =>
    invokeCleancode<boolean>(applicationUpdateChannels.claimPrompt, command),
  onApplicationUpdateChanged: (listener: (event: ApplicationUpdateSnapshot) => void) =>
    subscribeRendererEvent(applicationUpdateChannels.changed, listener),
  onAgentPeerCreationRequested: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:agent-peer-creation-requested', listener),
  completeAgentPeerCreation: (command: unknown) =>
    invokeCleancode('cleancode:complete-agent-peer-creation', command),
  exportApplicationDiagnostics: (command: unknown) =>
    invokeCleancode(applicationDiagnosticsChannels.export, command),
  getApplicationDiagnosticsSummary: () =>
    invokeCleancode(applicationDiagnosticsChannels.getSummary),
  getApplicationRepositoryStars: () => invokeCleancode<number>(applicationRepositoryStarsChannel),
  showApplicationQuitConfirmation: (command: ApplicationQuitConfirmationCommand) =>
    invokeCleancode<boolean>(applicationQuitChannels.show, command),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  getWindowFullScreenState: () => invokeCleancode<boolean>(windowFullScreenStateChannels.get),
  onWindowFullScreenStateChange: (listener: (event: unknown) => void) =>
    subscribeRendererEvent(windowFullScreenStateChannels.changed, listener),
  onMemoryPressure: (listener: (event: MemoryPressure) => void) =>
    subscribeRendererEvent(memoryPressureChannel, (payload) => {
      const pressure = decodeMemoryPressure(payload)
      if (pressure) listener(pressure)
    }),
  onApplicationQuitRequested: (listener: (request: ApplicationQuitRequest) => void) =>
    subscribeRendererEvent(applicationQuitChannels.requested, listener),
  listWorkbenches: () => invokeCleancode('cleancode:list-workbenches'),
  getWorkspaceDefaults: (command: unknown) =>
    invokeCleancode('cleancode:get-workspace-defaults', command),
  saveWorkspaceDefaults: (command: unknown) =>
    invokeCleancode('cleancode:save-workspace-defaults', command),
  cancelWorkspaceInitialization: (command: unknown) =>
    invokeCleancode('cleancode:cancel-workspace-initialization', command),
  listWorkspaceBaseBranches: (command: unknown) =>
    invokeCleancode('cleancode:list-workspace-base-branches', command),
  listWorkspaceInitializations: (command: unknown) =>
    invokeCleancode('cleancode:list-workspace-initializations', command),
  beginWorkspaceInitialization: (command: unknown) =>
    invokeCleancode('cleancode:begin-workspace-initialization', command),
  applyWorkspaceInitialization: (command: unknown) =>
    invokeCleancode('cleancode:apply-workspace-initialization', command),
  listProjectIssues: (command: unknown) =>
    invokeCleancode('cleancode:list-project-issues', command),
  getProjectIssue: (command: unknown) => invokeCleancode('cleancode:get-project-issue', command),
  configureProjectIssues: (command: unknown) =>
    invokeCleancode('cleancode:configure-project-issues', command),
  startIssueWorkspace: (command: unknown) =>
    invokeCleancode('cleancode:start-issue-workspace', command),
  prepareIssueWorkspace: (command: unknown) =>
    invokeCleancode('cleancode:prepare-issue-workspace', command),
  onIssueWorkspaceProgress: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:issue-workspace-progress', listener),
  addProject: () => invokeCleancode('cleancode:add-project'),
  removeProject: (command: unknown) => invokeCleancode('cleancode:remove-project', command),
  reorderProject: (command: unknown) => invokeCleancode('cleancode:reorder-project', command),
  createBranchWorkspace: (command: unknown) =>
    invokeCleancode('cleancode:create-branch-workspace', command),
  switchBranchWorkspace: (command: unknown) =>
    invokeCleancode('cleancode:switch-branch-workspace', command),
  archiveBranchWorkspace: (command: unknown) =>
    invokeCleancode('cleancode:archive-branch-workspace', command),
  checkoutMainWorkspaceBranch: (command: unknown) =>
    invokeCleancode('cleancode:checkout-main-workspace-branch', command),
  synchronizeProjectGitState: (command: unknown) =>
    invokeCleancode('cleancode:synchronize-project-git-state', command),
  getWorkspaceExternalOpenCapabilities: () =>
    invokeCleancode('cleancode:get-workspace-external-open-capabilities'),
  openWorkspaceExternally: (command: unknown) =>
    invokeCleancode('cleancode:open-workspace-externally', command),
  manageAgentProviders: (command: unknown) =>
    invokeCleancode('cleancode:manage-agent-providers', command),
  onAgentMaintenanceChanged: (listener: (snapshot: AgentMaintenanceSnapshot) => void) =>
    subscribeRendererEvent('cleancode:agent-maintenance-changed', listener),
  inspectAgentProvider: (command: unknown) =>
    invokeCleancode('cleancode:inspect-agent-provider', command),
  getAgentProviderPreferences: () => invokeCleancode('cleancode:get-agent-provider-preferences'),
  updateAgentProviderPreferences: (command: unknown) =>
    invokeCleancode('cleancode:update-agent-provider-preferences', command),
  discoverCreatableAgentProviders: (command?: unknown) =>
    invokeCleancode('cleancode:discover-creatable-agent-providers', command),
  listAgentActivities: () => invokeCleancode('cleancode:list-agent-activities'),
  listAgentNavigation: (scopes: unknown) =>
    invokeCleancode('cleancode:list-agent-navigation', scopes),
  listAgentProviders: () => invokeCleancode('cleancode:list-agent-providers'),
  attachAgentSession: (command: unknown) =>
    invokeCleancode('cleancode:attach-agent-session', command),
  updateAgentSessionMetadata: (command: unknown) =>
    invokeCleancode('cleancode:update-agent-session-metadata', command),
  createWorkspaceAgent: (command: unknown) =>
    invokeCleancode('cleancode:create-workspace-agent', command),
  renameWorkspaceAgent: (command: unknown) =>
    invokeCleancode('cleancode:rename-workspace-agent', command),
  updateWorkspaceAgentLayout: (command: unknown) =>
    invokeCleancode('cleancode:update-workspace-agent-layout', command),
  updateWorkspaceAgentMcpCapability: (command: unknown) =>
    invokeCleancode('cleancode:update-workspace-agent-mcp-capability', command),
  removeWorkspaceAgent: (command: unknown) =>
    invokeCleancode('cleancode:remove-workspace-agent', command),
  writeAgentSession: (command: unknown) =>
    invokeCleancode('cleancode:write-agent-session', command),
  resizeAgentSession: (command: unknown) =>
    invokeCleancode('cleancode:resize-agent-session', command),
  disposeAgentWorkspaceSession: (command: unknown) =>
    invokeCleancode('cleancode:dispose-agent-workspace-session', command),
  disposeProjectAgentSessions: (command: unknown) =>
    invokeCleancode('cleancode:dispose-project-agent-sessions', command),
  approveAgentTool: (command: unknown) => invokeCleancode('cleancode:approve-agent-tool', command),
  rejectAgentTool: (command: unknown) => invokeCleancode('cleancode:reject-agent-tool', command),
  replayAgentToolApprovals: (command: unknown) =>
    invokeCleancode('cleancode:replay-agent-tool-approvals', command),
  onAgentRuntimeChanged: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:agent-runtime-changed', listener),
  onAgentActivityChanged: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:agent-activity-changed', listener),
  onAgentTurnCompleted: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:agent-turn-completed', listener),
  onAgentGraphUpdated: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:agent-graph-updated', listener),
  onAgentToolApprovalRequested: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:agent-tool-approval-requested', listener),
  createCanvasStack: (command: unknown) =>
    invokeCleancode('cleancode:create-canvas-stack', command),
  moveCanvasStack: (command: unknown) => invokeCleancode('cleancode:move-canvas-stack', command),
  saveCanvasLayerOrder: (command: unknown) =>
    invokeCleancode('cleancode:save-canvas-layer-order', command),
  removeCanvasStack: (command: unknown) =>
    invokeCleancode('cleancode:remove-canvas-stack', command),
  createTerminalBlock: (command: unknown) =>
    invokeCleancode('cleancode:create-terminal-block', command),
  addQuickExecutionTarget: (command: unknown) =>
    invokeCleancode('cleancode:add-quick-execution-target', command),
  bindQuickExecutionSlot: (command: unknown) =>
    invokeCleancode('cleancode:bind-quick-execution-slot', command),
  clearQuickExecutionSlot: (command: unknown) =>
    invokeCleancode('cleancode:clear-quick-execution-slot', command),
  reorderQuickExecutionSlots: (command: unknown) =>
    invokeCleancode('cleancode:reorder-quick-execution-slots', command),
  createTerminalGroup: (command: unknown) =>
    invokeCleancode('cleancode:create-terminal-group', command),
  connectTerminalBlocks: (command: unknown) =>
    invokeCleancode('cleancode:connect-terminal-blocks', command),
  disconnectTerminalBlocks: (command: unknown) =>
    invokeCleancode('cleancode:disconnect-terminal-blocks', command),
  updateTerminalBlockMetadata: (command: unknown) =>
    invokeCleancode('cleancode:update-terminal-block-metadata', command),
  updateTerminalExecutionConfig: (command: unknown) =>
    invokeCleancode('cleancode:update-terminal-execution-config', command),
  updateTerminalDefinition: (command: unknown) =>
    invokeCleancode('cleancode:update-terminal-definition', command),
  updateTerminalGroupMetadata: (command: unknown) =>
    invokeCleancode('cleancode:update-terminal-group-metadata', command),
  setTerminalGroupCollapsed: (command: unknown) =>
    invokeCleancode('cleancode:set-terminal-group-collapsed', command),
  moveTerminalWorkflowToGroup: (command: unknown) =>
    invokeCleancode('cleancode:move-terminal-workflow-to-group', command),
  dissolveTerminalGroup: (command: unknown) =>
    invokeCleancode('cleancode:dissolve-terminal-group', command),
  resizeTerminalBlock: (command: unknown) =>
    invokeCleancode('cleancode:resize-terminal-block', command),
  updateGraphViewport: (command: unknown) =>
    invokeCleancode('cleancode:update-graph-viewport', command),
  moveBlock: (command: unknown) => invokeCleancode('cleancode:move-block', command),
  moveTerminalGroup: (command: unknown) =>
    invokeCleancode('cleancode:move-terminal-group', command),
  deleteBlock: (command: unknown) => invokeCleancode('cleancode:delete-block', command),
  deleteTerminalScope: (command: unknown) =>
    invokeCleancode('cleancode:delete-terminal-scope', command),
  listBlockTemplates: (command: unknown) =>
    invokeCleancode('cleancode:list-block-templates', command),
  saveBlockTemplate: (command: unknown) =>
    invokeCleancode('cleancode:save-block-template', command),
  updateBlockTemplate: (command: unknown) =>
    invokeCleancode('cleancode:update-block-template', command),
  moveBlockTemplate: (command: unknown) =>
    invokeCleancode('cleancode:move-block-template', command),
  deleteBlockTemplate: (command: unknown) =>
    invokeCleancode('cleancode:delete-block-template', command),
  instantiateBlockTemplate: (command: unknown) =>
    invokeCleancode('cleancode:instantiate-block-template', command),
  startTerminal: (command: unknown) => invokeCleancode('cleancode:start-terminal', command),
  launchTerminal: (command: unknown) => invokeCleancode('cleancode:launch-terminal', command),
  openTerminalServiceEndpoint: (command: unknown) =>
    invokeCleancode('cleancode:open-terminal-service-endpoint', command),
  previewTerminalFile: (command: unknown) =>
    invokeCleancode('cleancode:preview-terminal-file', command),
  requestTerminalPaste: () => invokeCleancode<void>('cleancode:request-terminal-paste'),
  openTerminalLink: (command: unknown) => invokeCleancode('cleancode:open-terminal-link', command),
  writeTerminal: (command: unknown) => invokeCleancode('cleancode:write-terminal', command),
  resizeTerminal: (command: unknown) => invokeCleancode('cleancode:resize-terminal', command),
  interruptTerminal: (command: unknown) => invokeCleancode('cleancode:interrupt-terminal', command),
  listTerminalSessions: (command: unknown) =>
    invokeCleancode('cleancode:list-terminal-sessions', command),
  getTerminalRuntimeAvailability: () =>
    invokeCleancode('cleancode:get-terminal-runtime-availability'),
  retryTerminalRuntime: () => invokeCleancode('cleancode:retry-terminal-runtime'),
  listRecoveredTerminalSessions: () =>
    invokeCleancode('cleancode:list-recovered-terminal-sessions'),
  listRecoveredTerminalServiceEndpoints: () =>
    invokeCleancode('cleancode:list-recovered-terminal-service-endpoints'),
  setTerminalRetention: (command: unknown) =>
    invokeCleancode('cleancode:set-terminal-retention', command),
  listTerminalWorkingDirectories: (command: unknown) =>
    invokeCleancode('cleancode:list-terminal-working-directories', command),
  terminateTerminal: (command: unknown) => invokeCleancode('cleancode:terminate-terminal', command),
  attachTerminalView: (command: unknown) =>
    invokeCleancode('cleancode:attach-terminal-view', command),
  detachTerminalView: (command: unknown) =>
    invokeCleancode('cleancode:detach-terminal-view', command),
  updateTerminalScrollback: (command: unknown) =>
    invokeCleancode('cleancode:update-terminal-scrollback', command),
  startTerminalWorkflow: (command: unknown) =>
    invokeCleancode('cleancode:start-terminal-workflow', command),
  stopTerminalWorkflow: (command: unknown) =>
    invokeCleancode('cleancode:stop-terminal-workflow', command),
  getTerminalWorkflows: (command: unknown) =>
    invokeCleancode('cleancode:get-terminal-workflows', command),
  onTerminalWorkflowEvent: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:terminal-workflow-event', listener),
  onTerminalRunEvent: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:terminal-run-event', listener),
  onTerminalOutput: (listener: (event: unknown) => void) => {
    const subscription = (_event: Electron.IpcRendererEvent, outputEvent: unknown) => {
      listener(outputEvent)
    }

    ipcRenderer.on('cleancode:terminal-output', subscription)

    return () => ipcRenderer.removeListener('cleancode:terminal-output', subscription)
  },
  onTerminalViewOutput: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:terminal-view-output', listener),
  onTerminalSessionUpdated: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:terminal-session-updated', listener),
  onTerminalWorkingDirectoryChanged: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:terminal-working-directory-changed', listener),
  onTerminalRuntimeAvailability: (listener: (event: unknown) => void) =>
    subscribeRendererEvent('cleancode:terminal-runtime-availability', listener),
  onTerminalExit: (listener: (event: unknown) => void) => {
    const subscription = (_event: Electron.IpcRendererEvent, exitEvent: unknown) => {
      listener(exitEvent)
    }

    ipcRenderer.on('cleancode:terminal-exit', subscription)

    return () => ipcRenderer.removeListener('cleancode:terminal-exit', subscription)
  }
} as const

contextBridge.exposeInMainWorld('cleancode', cleancodeApi)

function subscribeRendererEvent<TEvent>(
  channel: string,
  listener: (event: TEvent) => void
): () => void {
  const subscription = (_event: Electron.IpcRendererEvent, payload: unknown) => {
    listener(payload as TEvent)
  }

  ipcRenderer.on(channel, subscription)

  return () => ipcRenderer.removeListener(channel, subscription)
}

async function invokeCleancode<TResult>(channel: string, command?: unknown): Promise<TResult> {
  return unwrapIpcResult<TResult>(await ipcRenderer.invoke(channel, command))
}

function unwrapIpcResult<TResult>(result: unknown): TResult {
  if (isIpcFailureResult(result)) {
    // contextBridge copies Error instances without custom fields such as code and details.
    // Reject with the serialized value so the renderer can still identify the failure.
    throw result.error
  }

  if (isIpcSuccessResult<TResult>(result)) {
    return result.value
  }

  throw {
    code: 'UNEXPECTED_ERROR',
    isExpected: false,
    message: 'Unexpected application error.'
  } satisfies SerializedAppError
}

function isIpcSuccessResult<TResult>(
  result: IpcInvokeResult<TResult> | unknown
): result is Extract<IpcInvokeResult<TResult>, { readonly ok: true }> {
  return isRecord(result) && result.ok === true && 'value' in result
}

function isIpcFailureResult<TResult>(
  result: IpcInvokeResult<TResult> | unknown
): result is Extract<IpcInvokeResult<TResult>, { readonly ok: false }> {
  return (
    isRecord(result) &&
    result.ok === false &&
    isSerializedAppError(result.error, isRegisteredApplicationErrorCode)
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
