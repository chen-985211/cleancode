import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject
} from 'react'

import type {
  AgentRuntimeChangedEvent,
  AgentSessionSnapshot
} from '../../../contexts/agent/application/dto/AgentSessionProtocol'
import type { WorkspaceAgentSnapshot } from '../../../contexts/agent/application/dto/WorkspaceAgentSnapshot'
import type {
  AgentAttachMode,
  AgentAttachOperation
} from '../../../contexts/agent/presentation/view-models/AgentAttachmentPresentation'
import {
  applyAgentRuntimeEvent,
  rememberLatestAgentRuntimeEvent
} from '../../../contexts/agent/presentation/view-models/agentRuntimeReconciliation'
import type { AgentTerminalMeasurement } from '../workbench/nodes/agent/agentConsoleModel'
import { isTestRuntime } from '../workbench/nodes/agent/agentConsoleModel'
import { readTerminalSourceTheme } from '../../../contexts/run/presentation/terminal-surface/terminalTheme'
import { defaultTerminalDimensions } from '../types/terminalFlowNode'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'
import { AgentSessionBindingContext } from './agentSessionBindingContext'
import type { AgentSessionBinding } from './agentSessionBindingStore'

interface UseAgentSessionAttachmentInput {
  readonly activeAgent: WorkspaceAgentSnapshot
  readonly currentWorkbench: WorkbenchSnapshot | null
  readonly currentWorkspace: WorkbenchSnapshot['project']['workspaces'][number] | null
  readonly currentWorkspaceKey: string | null
  readonly dimensionsRef: MutableRefObject<AgentTerminalMeasurement | null>
}

export function useAgentSessionAttachment({
  activeAgent,
  currentWorkbench,
  currentWorkspace,
  currentWorkspaceKey,
  dimensionsRef
}: UseAgentSessionAttachmentInput) {
  const bindingStore = useContext(AgentSessionBindingContext)
  const retainedBinding = currentWorkspaceKey
    ? (bindingStore?.read(currentWorkspaceKey, activeAgent) ?? null)
    : null
  const [attachAttempt, setAttachAttempt] = useState(0)
  const [operation, setOperationState] = useState<AgentAttachOperation>({ status: 'idle' })
  const [session, setSession] = useState<AgentSessionSnapshot | null>(
    retainedBinding?.session ?? null
  )
  const inFlightRef = useRef<{ readonly requestId: number; readonly workspaceKey: string } | null>(
    null
  )
  const isMountedRef = useRef(true)
  const metadataRequestSequenceRef = useRef(0)
  const operationRef = useRef<AgentAttachOperation>(operation)
  const pendingRuntimeEventsRef = useRef(new Map<string, AgentRuntimeChangedEvent>())
  const requestSequenceRef = useRef(0)
  const restartRequestRef = useRef<{
    readonly mode: AgentAttachMode
    readonly workspaceKey: string
  } | null>(null)
  const scopeGenerationRef = useRef(0)
  const sessionBindingRef = useRef<AgentSessionBinding | null>(retainedBinding)
  const resumedSessionRef = useRef(retainedBinding?.session.sessionId)
  const retainedBindingRef = useRef(retainedBinding)
  retainedBindingRef.current = retainedBinding

  const commitBinding = useCallback(
    (binding: AgentSessionBinding) => {
      sessionBindingRef.current = binding
      bindingStore?.remember(binding)
      setSession(binding.session)
    },
    [bindingStore]
  )

  const setOperation = useCallback((nextOperation: AgentAttachOperation) => {
    if (
      (nextOperation.status === 'idle' || nextOperation.status === 'measuring') &&
      operationRef.current.status === nextOperation.status
    )
      return
    operationRef.current = nextOperation
    setOperationState(nextOperation)
  }, [])

  useLayoutEffect(() => {
    scopeGenerationRef.current += 1
    requestSequenceRef.current += 1
    metadataRequestSequenceRef.current += 1
    inFlightRef.current = null
    pendingRuntimeEventsRef.current.clear()
    restartRequestRef.current = null
    if (sessionBindingRef.current?.workspaceKey !== currentWorkspaceKey) {
      sessionBindingRef.current = retainedBindingRef.current
      resumedSessionRef.current = retainedBindingRef.current?.session.sessionId
      setSession(retainedBindingRef.current?.session ?? null)
    }
    setOperation(
      currentWorkspaceKey && !sessionBindingRef.current
        ? { status: 'measuring' }
        : { status: 'idle' }
    )
  }, [currentWorkspaceKey, setOperation])

  // A rejected projection gets one authoritative attach. Never loop on a fresh response.
  const onStaleView = useCallback(() => {
    const binding = sessionBindingRef.current
    if (
      !binding ||
      binding.workspaceKey !== currentWorkspaceKey ||
      binding.session.sessionId !== resumedSessionRef.current ||
      inFlightRef.current
    )
      return false
    resumedSessionRef.current = undefined
    bindingStore?.invalidate(binding)
    sessionBindingRef.current = null
    metadataRequestSequenceRef.current += 1
    setSession(null)
    setAttachAttempt((attempt) => attempt + 1)
    return true
  }, [bindingStore, currentWorkspaceKey])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      requestSequenceRef.current += 1
      metadataRequestSequenceRef.current += 1
    }
  }, [])

  const projectDirectory = currentWorkbench?.project.directory ?? null
  const projectId = currentWorkbench?.project.id ?? null
  const workspaceDirectory = currentWorkspace?.directory ?? null
  const workspaceId = currentWorkspace?.workspaceId ?? null
  const gitBranch = currentWorkspace?.gitBranch ?? null

  useEffect(() => {
    const api = window.cleancode
    if (
      !api?.attachAgentSession ||
      !currentWorkspaceKey ||
      !projectDirectory ||
      !projectId ||
      !workspaceDirectory ||
      !workspaceId
    ) {
      setOperation({ status: 'idle' })
      return undefined
    }
    const restartRequest = restartRequestRef.current
    const mode =
      restartRequest?.workspaceKey === currentWorkspaceKey ? restartRequest.mode : 'initial'
    if (mode === 'initial' && sessionBindingRef.current?.workspaceKey === currentWorkspaceKey) {
      setOperation({ status: 'idle' })
      return undefined
    }
    if (inFlightRef.current?.workspaceKey === currentWorkspaceKey) return undefined
    if (!isTestRuntime() && dimensionsRef.current?.workspaceKey !== currentWorkspaceKey) {
      setOperation({ status: 'measuring' })
      return undefined
    }

    restartRequestRef.current = null
    const requestId = ++requestSequenceRef.current
    inFlightRef.current = { requestId, workspaceKey: currentWorkspaceKey }
    setOperation({ mode, status: 'pending' })
    const measuredDimensions =
      dimensionsRef.current?.workspaceKey === currentWorkspaceKey
        ? dimensionsRef.current.dimensions
        : defaultTerminalDimensions

    void api
      .attachAgentSession({
        agentId: activeAgent.agentId,
        agentName: activeAgent.name,
        columns: measuredDimensions.columns,
        gitBranch,
        projectDirectory,
        projectId,
        providerId: activeAgent.providerId,
        restartMode: mode === 'initial' ? undefined : mode,
        rows: measuredDimensions.rows,
        terminalSourceTheme: readTerminalSourceTheme(),
        workspaceDirectory,
        workspaceId
      })
      .then((nextSession) => {
        if (!isCurrentRequest(requestId, currentWorkspaceKey)) return
        resumedSessionRef.current = undefined
        const pendingRuntimeEvent = pendingRuntimeEventsRef.current.get(nextSession.sessionId)
        const committedSession = pendingRuntimeEvent
          ? applyAgentRuntimeEvent(nextSession, pendingRuntimeEvent)
          : nextSession
        pendingRuntimeEventsRef.current.delete(nextSession.sessionId)
        commitBinding({
          agentName: activeAgent.name,
          session: committedSession,
          workspaceKey: currentWorkspaceKey
        })
        setOperation({ status: 'idle' })

        const latestMeasurement = dimensionsRef.current
        if (
          latestMeasurement?.workspaceKey === currentWorkspaceKey &&
          !haveSameDimensions(measuredDimensions, latestMeasurement.dimensions)
        ) {
          void api.resizeAgentSession({
            ...latestMeasurement.dimensions,
            sessionId: nextSession.sessionId
          })
        }
      })
      .catch(() => {
        if (!isCurrentRequest(requestId, currentWorkspaceKey)) return
        setOperation({ mode, status: 'failed' })
      })
      .finally(() => {
        if (inFlightRef.current?.requestId === requestId) inFlightRef.current = null
      })

    return undefined

    function isCurrentRequest(candidateRequestId: number, candidateWorkspaceKey: string): boolean {
      return (
        isMountedRef.current &&
        requestSequenceRef.current === candidateRequestId &&
        currentWorkspaceKey === candidateWorkspaceKey
      )
    }
  }, [
    activeAgent.agentId,
    activeAgent.name,
    activeAgent.providerId,
    attachAttempt,
    commitBinding,
    currentWorkspaceKey,
    dimensionsRef,
    gitBranch,
    projectDirectory,
    projectId,
    setOperation,
    workspaceDirectory,
    workspaceId
  ])

  useEffect(() => {
    const api = window.cleancode
    const activeBinding = sessionBindingRef.current
    if (
      !api?.updateAgentSessionMetadata ||
      !currentWorkspaceKey ||
      activeBinding?.workspaceKey !== currentWorkspaceKey ||
      activeBinding.agentName === activeAgent.name
    ) {
      return undefined
    }

    const requestId = ++metadataRequestSequenceRef.current
    const sessionId = activeBinding.session.sessionId
    void api
      .updateAgentSessionMetadata({
        agentId: activeAgent.agentId,
        agentName: activeAgent.name,
        sessionId
      })
      .then((accepted) => {
        if (
          !accepted ||
          !isMountedRef.current ||
          metadataRequestSequenceRef.current !== requestId
        ) {
          return
        }
        const currentBinding = sessionBindingRef.current
        if (
          currentBinding?.workspaceKey !== currentWorkspaceKey ||
          currentBinding.session.sessionId !== sessionId
        ) {
          return
        }
        commitBinding({ ...currentBinding, agentName: activeAgent.name })
      })
      .catch(() => undefined)

    return undefined
  }, [
    activeAgent.agentId,
    activeAgent.name,
    commitBinding,
    currentWorkspaceKey,
    session?.sessionId
  ])

  // useAgentTerminalView records every size in dimensionsRef. A retained session
  // can resize in place without sending the entire console through React again.
  const onTerminalMeasured = useCallback(() => {
    if (
      operationRef.current.status === 'measuring' &&
      dimensionsRef.current?.workspaceKey === currentWorkspaceKey
    )
      setAttachAttempt((attempt) => attempt + 1)
  }, [currentWorkspaceKey, dimensionsRef])

  const requestAttach = useCallback(
    (mode: AgentAttachMode) => {
      if (!currentWorkspaceKey || operationRef.current.status === 'pending') return
      restartRequestRef.current = { mode, workspaceKey: currentWorkspaceKey }
      setOperation({ mode, status: 'pending' })
      setAttachAttempt((attempt) => attempt + 1)
    },
    [currentWorkspaceKey, setOperation]
  )

  const retryAttachment = useCallback(() => {
    const currentOperation = operationRef.current
    requestAttach(currentOperation.status === 'failed' ? currentOperation.mode : 'initial')
  }, [requestAttach])

  const applyRuntimeChange = useCallback(
    (event: AgentRuntimeChangedEvent) => {
      const activeBinding = sessionBindingRef.current
      if (activeBinding?.session.sessionId !== event.sessionId) {
        rememberLatestAgentRuntimeEvent(pendingRuntimeEventsRef.current, event)
        return
      }
      const nextSession = applyAgentRuntimeEvent(activeBinding.session, event)
      if (nextSession === activeBinding.session) return
      commitBinding({ ...activeBinding, session: nextSession })
    },
    [commitBinding]
  )

  const replaceSession = useCallback(
    (nextSession: AgentSessionSnapshot) => {
      if (!currentWorkspaceKey) return
      resumedSessionRef.current = undefined
      const pendingRuntimeEvent = pendingRuntimeEventsRef.current.get(nextSession.sessionId)
      const committedSession = pendingRuntimeEvent
        ? applyAgentRuntimeEvent(nextSession, pendingRuntimeEvent)
        : nextSession
      pendingRuntimeEventsRef.current.delete(nextSession.sessionId)
      commitBinding({
        agentName: activeAgent.name,
        session: committedSession,
        workspaceKey: currentWorkspaceKey
      })
      setOperation({ status: 'idle' })
    },
    [activeAgent.name, commitBinding, currentWorkspaceKey, setOperation]
  )

  const writeInput = useCallback((input: string) => {
    const activeBinding = sessionBindingRef.current
    if (!activeBinding) return
    void window.cleancode?.writeAgentSession({
      input,
      sessionId: activeBinding.session.sessionId
    })
  }, [])

  return {
    applyRuntimeChange,
    onStaleView,
    onTerminalMeasured,
    operation,
    replaceSession,
    requestRestart: requestAttach,
    retryAttachment,
    scopeGenerationRef,
    session:
      sessionBindingRef.current?.workspaceKey === currentWorkspaceKey
        ? session
        : (retainedBinding?.session ?? null),
    writeInput
  }
}

function haveSameDimensions(
  left: AgentTerminalMeasurement['dimensions'],
  right: AgentTerminalMeasurement['dimensions']
): boolean {
  return left.columns === right.columns && left.rows === right.rows
}
