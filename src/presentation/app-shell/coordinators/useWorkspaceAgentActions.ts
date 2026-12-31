import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'

import {
  defaultAgentLayoutSize,
  type WorkspaceAgentSnapshot
} from '../../../contexts/agent/application/dto/WorkspaceAgentSnapshot'
import type { ChangeAgentMcpCapability } from '../types/agentConsoleFlowNode'
import { isAgentRemovalPending, type AgentRemoval } from '../projections/agentRemoval'
import { toAgentFlowNodeId } from '../projections/agentConsoleFlowNode'
import { findCurrentWorkspace } from '../context-adapters/project/findCurrentWorkspace'
import type { WorkbenchNodeLayoutInput } from '../types/workbenchNodeLayout'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'
import type { WorkbenchNodeLayoutCommitQueue } from '../workbench/nodes/workbenchNodeLayoutCommitQueue'
import { useI18n } from '../../i18n/useI18n'
import type { NotifyApp } from '../../shared/notifications/appNotifications'
import type {
  WorkbenchNodeCreationCoordinator,
  WorkbenchNodeCreationReservation
} from '../workbench/creation/workbenchNodeCreationCoordinator'
import type { WorkbenchNodeSize } from '../workbench/creation/workbenchNodeCreationPolicy'
import { scheduleWorkbenchCreatedObjectFocus } from '../projections/workbenchObjectMotion'

type CurrentWorkspace = WorkbenchSnapshot['project']['workspaces'][number]

export function useWorkspaceAgentActions({
  currentWorkbench,
  currentWorkspace,
  defaultProviderId,
  layoutCommitQueue,
  nodeCreationCoordinator,
  notify,
  onConfigureAgentProviders,
  onWorkspaceAgentCreated,
  reserveWorkbenchNodeCreation,
  setCurrentWorkbench,
  setSelectedAgentId,
  setWorkbenches
}: {
  readonly currentWorkbench: WorkbenchSnapshot | null
  readonly currentWorkspace: CurrentWorkspace | undefined
  readonly defaultProviderId: string | null
  readonly layoutCommitQueue: WorkbenchNodeLayoutCommitQueue
  readonly nodeCreationCoordinator: WorkbenchNodeCreationCoordinator
  readonly notify: NotifyApp
  readonly onConfigureAgentProviders: () => void
  readonly onWorkspaceAgentCreated: (agent: WorkspaceAgentSnapshot) => void
  readonly reserveWorkbenchNodeCreation: (
    nodeSize: WorkbenchNodeSize
  ) => WorkbenchNodeCreationReservation | null
  readonly setCurrentWorkbench: Dispatch<SetStateAction<WorkbenchSnapshot | null>>
  readonly setSelectedAgentId: Dispatch<SetStateAction<string | null>>
  readonly setWorkbenches: Dispatch<SetStateAction<WorkbenchSnapshot[]>>
}) {
  const { t } = useI18n()
  const [isCreatingAgent, setIsCreatingAgent] = useState(false)
  const creationBusyRef = useRef(false)
  const cancelScheduledCreationFocusRef = useRef<(() => void) | null>(null)
  const creationGenerationRef = useRef(0)
  const warnedWorkspaceScopesRef = useRef(new Set<string>())
  const workspaceScopeKey =
    currentWorkbench && currentWorkspace
      ? `${currentWorkbench.project.id}\0${currentWorkspace.workspaceId}`
      : null
  const workspaceScopeKeyRef = useRef(workspaceScopeKey)
  workspaceScopeKeyRef.current = workspaceScopeKey

  useEffect(() => {
    creationGenerationRef.current += 1
    creationBusyRef.current = false
    setIsCreatingAgent(false)
    return () => {
      cancelScheduledCreationFocusRef.current?.()
      cancelScheduledCreationFocusRef.current = null
    }
  }, [workspaceScopeKey])

  const createWorkspaceAgent = useCallback(
    async (providerId?: string, requestedAgentId?: string) => {
      if (!currentWorkbench || !currentWorkspace || creationBusyRef.current) return
      const existing = requestedAgentId
        ? currentWorkbench.agents?.find((agent) => agent.agentId === requestedAgentId)
        : undefined
      if (existing) return existing.providerId === providerId ? existing : undefined
      const selectedProviderId = providerId ?? defaultProviderId
      if (!selectedProviderId) {
        onConfigureAgentProviders()
        return
      }
      const reservation = reserveWorkbenchNodeCreation(defaultAgentLayoutSize)

      if (!reservation) {
        return
      }

      const generation = ++creationGenerationRef.current
      creationBusyRef.current = true
      const scopeKey = workspaceScopeKey
      let isCommitted = false
      setIsCreatingAgent(true)
      if (
        (currentWorkbench.agents?.length ?? 0) > 0 &&
        scopeKey &&
        !warnedWorkspaceScopesRef.current.has(scopeKey)
      ) {
        warnedWorkspaceScopesRef.current.add(scopeKey)
        notify({
          autoDismissMs: 6_000,
          kind: 'info',
          message: t('agent.multipleNotice'),
          title: t('agent.multipleNoticeTitle')
        })
      }
      try {
        const created =
          (await window.cleancode?.createWorkspaceAgent({
            agentId: requestedAgentId ?? createAgentId(),
            gitBranch: currentWorkspace.gitBranch,
            projectDirectory: currentWorkbench.project.directory,
            projectId: currentWorkbench.project.id,
            providerId: selectedProviderId,
            initialPosition: reservation.position,
            workspaceDirectory: currentWorkspace.directory,
            workspaceId: currentWorkspace.workspaceId
          })) ?? null
        if (
          generation !== creationGenerationRef.current ||
          workspaceScopeKeyRef.current !== scopeKey
        ) {
          return created ?? undefined
        }
        if (!created) throw new Error('Agent creation returned no snapshot.')
        nodeCreationCoordinator.commit(
          reservation.reservationId,
          toAgentFlowNodeId(created.agentId)
        )
        isCommitted = true
        updateWorkspaceAgentState(setCurrentWorkbench, created)
        setWorkbenches((entries) =>
          entries.map((workbench) => updateWorkbenchAgent(workbench, created))
        )
        cancelScheduledCreationFocusRef.current?.()
        cancelScheduledCreationFocusRef.current = scheduleWorkbenchCreatedObjectFocus(() => {
          cancelScheduledCreationFocusRef.current = null
          if (
            generation === creationGenerationRef.current &&
            workspaceScopeKeyRef.current === scopeKey
          ) {
            onWorkspaceAgentCreated(created)
          }
        })
        return created
      } catch {
        if (
          generation === creationGenerationRef.current &&
          workspaceScopeKeyRef.current === scopeKey
        ) {
          notify({
            kind: 'error',
            message: t('agent.creationFailedDescription'),
            title: t('agent.creationFailed')
          })
        }
      } finally {
        if (!isCommitted) {
          nodeCreationCoordinator.release(reservation.reservationId)
        }
        if (generation === creationGenerationRef.current) {
          creationBusyRef.current = false
          setIsCreatingAgent(false)
        }
      }
    },
    [
      currentWorkbench,
      currentWorkspace,
      defaultProviderId,
      nodeCreationCoordinator,
      notify,
      onConfigureAgentProviders,
      onWorkspaceAgentCreated,
      reserveWorkbenchNodeCreation,
      setCurrentWorkbench,
      setWorkbenches,
      t,
      workspaceScopeKey
    ]
  )

  useEffect(
    () =>
      window.cleancode?.onAgentPeerCreationRequested?.((request) => {
        void (async () => {
          const isCurrent =
            currentWorkbench?.project.id === request.projectId &&
            currentWorkspace?.workspaceId === request.workspaceId
          const created = isCurrent
            ? await createWorkspaceAgent(request.providerId, request.agentId)
            : undefined
          await window.cleancode?.completeAgentPeerCreation({
            requestId: request.requestId,
            created: Boolean(created)
          })
        })().catch(() => undefined)
      }),
    [createWorkspaceAgent, currentWorkbench?.project.id, currentWorkspace?.workspaceId]
  )

  const updateAgentInWorkspace = useCallback(
    (updated: WorkspaceAgentSnapshot): void => {
      const update = (workbench: WorkbenchSnapshot): WorkbenchSnapshot => {
        if (
          workbench.project.id !== updated.projectId ||
          findCurrentWorkspace(workbench)?.workspaceId !== updated.workspaceId
        ) {
          return workbench
        }

        return {
          ...workbench,
          agents: replaceAgent(workbench.agents ?? [], updated)
        }
      }

      setCurrentWorkbench((workbench) => (workbench ? update(workbench) : workbench))
      setWorkbenches((entries) => entries.map(update))
    },
    [setCurrentWorkbench, setWorkbenches]
  )

  const renameWorkspaceAgent = useCallback(
    async (agent: WorkspaceAgentSnapshot, name: string) => {
      const updated = await window.cleancode?.renameWorkspaceAgent({
        agentId: agent.agentId,
        name,
        projectId: agent.projectId,
        workspaceId: agent.workspaceId
      })
      if (updated) updateAgentInWorkspace(updated)
    },
    [updateAgentInWorkspace]
  )

  const updateWorkspaceAgentMcpCapability = useCallback<ChangeAgentMcpCapability>(
    async (agent, cleancodeMcpEnabled, intent) => {
      const result = await window.cleancode?.updateWorkspaceAgentMcpCapability({
        agentId: agent.agentId,
        cleancodeMcpEnabled,
        ...(intent === 'reconnect' ? { intent } : {}),
        projectId: agent.projectId,
        workspaceId: agent.workspaceId
      })
      if (result) updateAgentInWorkspace(result.agent)
      return result
    },
    [updateAgentInWorkspace]
  )

  const updateWorkspaceAgentLayout = useCallback(
    async (
      agent: WorkspaceAgentSnapshot,
      position: { readonly x: number; readonly y: number },
      size: { readonly width: number; readonly height: number }
    ): Promise<void> => {
      await layoutCommitQueue.enqueue(
        `agent:${agent.projectId}:${agent.workspaceId}:${agent.agentId}`,
        () =>
          window.cleancode?.updateWorkspaceAgentLayout({
            agentId: agent.agentId,
            layout: { position, size },
            projectId: agent.projectId,
            workspaceId: agent.workspaceId
          }) ?? Promise.resolve(undefined),
        (updated) => {
          if (updated) updateAgentInWorkspace(updated)
        }
      )
    },
    [layoutCommitQueue, updateAgentInWorkspace]
  )

  const resizeWorkspaceAgent = useCallback(
    async (agent: WorkspaceAgentSnapshot, layout: WorkbenchNodeLayoutInput) => {
      await updateWorkspaceAgentLayout(agent, layout.position, layout.size)
    },
    [updateWorkspaceAgentLayout]
  )

  const moveWorkspaceAgent = useCallback(
    async (
      agent: WorkspaceAgentSnapshot,
      position: { readonly x: number; readonly y: number },
      size: { readonly width: number; readonly height: number }
    ) => updateWorkspaceAgentLayout(agent, position, size),
    [updateWorkspaceAgentLayout]
  )

  // Both menus can fire before React commits. Reserve the scoped identity synchronously.
  const removals = useRef<readonly AgentRemoval[]>([])
  const [pendingAgentRemovals, setPendingAgentRemovals] = useState(removals.current)
  const removeWorkspaceAgent = useCallback(
    async (agent: WorkspaceAgentSnapshot) => {
      const { agentId, projectId, workspaceId } = agent
      if (
        workspaceScopeKeyRef.current !== `${projectId}\0${workspaceId}` ||
        isAgentRemovalPending(removals.current, agent)
      )
        return
      const request = { agentId, projectId, workspaceId }
      removals.current = [...removals.current, request]
      setPendingAgentRemovals(removals.current)
      setSelectedAgentId((id) => (id === agentId ? null : id))
      try {
        const remaining = await window.cleancode?.removeWorkspaceAgent(request)
        if (!remaining || remaining.some((entry) => entry.agentId === agentId)) {
          reportFailure()
          return
        }
        // The response may predate a create, rename or another removal in this workspace.
        const apply = (workbench: WorkbenchSnapshot): WorkbenchSnapshot => {
          if (
            workbench.project.id !== projectId ||
            workbench.graph.workspaceId !== workspaceId ||
            !workbench.agents?.some((entry) => entry.agentId === agentId)
          )
            return workbench
          return {
            ...workbench,
            agents: workbench.agents.filter((entry) => entry.agentId !== agentId)
          }
        }
        setCurrentWorkbench((current) => current && apply(current))
        setWorkbenches((entries) => entries.map(apply))
      } catch {
        reportFailure()
      } finally {
        removals.current = removals.current.filter((entry) => entry !== request)
        setPendingAgentRemovals(removals.current)
      }

      function reportFailure() {
        notify({
          kind: 'error',
          title: t('agent.removalFailed', { agentName: agent.name }),
          message: t('agent.removalFailedDescription')
        })
      }
    },
    [notify, setCurrentWorkbench, setSelectedAgentId, setWorkbenches, t]
  )

  const createAgentManually = useCallback(
    async (providerId?: string): Promise<void> => {
      await createWorkspaceAgent(providerId)
    },
    [createWorkspaceAgent]
  )

  return {
    createWorkspaceAgent: createAgentManually,
    isCreatingAgent,
    moveWorkspaceAgent,
    pendingAgentRemovals,
    removeWorkspaceAgent,
    renameWorkspaceAgent,
    resizeWorkspaceAgent,
    updateWorkspaceAgentMcpCapability
  }
}

function replaceAgent(
  agents: readonly WorkspaceAgentSnapshot[],
  updated: WorkspaceAgentSnapshot
): readonly WorkspaceAgentSnapshot[] {
  return agents.map((agent) => (agent.agentId === updated.agentId ? updated : agent))
}

function upsertAgent(
  agents: readonly WorkspaceAgentSnapshot[],
  updated: WorkspaceAgentSnapshot
): readonly WorkspaceAgentSnapshot[] {
  return agents.some((agent) => agent.agentId === updated.agentId)
    ? replaceAgent(agents, updated)
    : [...agents, updated]
}

function updateWorkbenchAgent(
  workbench: WorkbenchSnapshot,
  updated: WorkspaceAgentSnapshot
): WorkbenchSnapshot {
  return workbench.project.id === updated.projectId &&
    findCurrentWorkspace(workbench)?.workspaceId === updated.workspaceId
    ? { ...workbench, agents: upsertAgent(workbench.agents ?? [], updated) }
    : workbench
}

function updateWorkspaceAgentState(
  setCurrentWorkbench: Dispatch<SetStateAction<WorkbenchSnapshot | null>>,
  updated: WorkspaceAgentSnapshot
): void {
  setCurrentWorkbench((workbench) =>
    workbench ? updateWorkbenchAgent(workbench, updated) : workbench
  )
}

function createAgentId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `agent-${Date.now()}-${Math.random()}`
}
