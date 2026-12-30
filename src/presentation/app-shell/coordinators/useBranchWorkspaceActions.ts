import type { StartIssueWorkspaceCommand } from '../../../contexts/project/application/dto/ProjectIssues'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type SetStateAction
} from 'react'
import { flushSync } from 'react-dom'

import { resolveUserFacingErrorMessage } from '../../shared/errors/appErrorMessages'
import type {
  AppNotificationController,
  AppNotificationInput
} from '../../shared/notifications/appNotifications'
import type { Translate } from '../../i18n/messages'
import { useI18n } from '../../i18n/useI18n'
import { manualWorkspaceSelectionBrowserEventName } from './useTerminalWorkspaceSynchronization'
import type { WorkspaceDefaults } from '../../../contexts/project/application/dto/WorkspaceInitializationDetails'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'

interface UseBranchWorkspaceActionsInput {
  readonly prepareWorkspaceReturn?: (
    projectId: string,
    workspaceId: string,
    lifetime: AbortSignal
  ) => Promise<void> | undefined
  readonly currentWorkbench: WorkbenchSnapshot | null
  readonly notifications: AppNotificationController
  readonly replaceWorkbench: (workbench: WorkbenchSnapshot) => void
  readonly rememberCreatedWorkspace: (workbench: WorkbenchSnapshot) => void
  readonly rememberCheckout: (origin: WorkbenchSnapshot, checkout: WorkbenchSnapshot) => void
  readonly setHoveredTerminalBlockId: Dispatch<SetStateAction<string | null>>
  readonly setSelectedTerminalBlockId: Dispatch<SetStateAction<string | null>>
  readonly forgetWorkspaceTerminalStates: (projectId: string, workspaceId: string) => void
}

type WorkspaceActionFallbackKey =
  | 'workspaceAction.selectFailed'
  | 'workspaceAction.createFailed'
  | 'workspaceAction.archiveFailed'
  | 'workspaceAction.checkoutFailed'

type WorkspaceActionTitleKey =
  | 'workspaceAction.selectFailedTitle'
  | 'workspaceAction.createFailedTitle'
  | 'workspaceAction.archiveFailedTitle'
  | 'workspaceAction.checkoutFailedTitle'

interface PublishedWorkspaceActionError {
  readonly error: unknown
  readonly fallbackKey: WorkspaceActionFallbackKey
  readonly notificationId: string
  readonly occurrenceId: string
  readonly titleKey: WorkspaceActionTitleKey
}

export type PrepareRestoredViews = (
  target: WorkbenchSnapshot,
  lifetime: AbortSignal
) => Promise<void> | undefined

export type WorkspaceSelectionResult = 'failed' | 'selected' | 'superseded'

// A retained view can be disposed while the selection is in flight. In that case the
// incoming canvas restores it normally. Only the actual selection can fail navigation.
function tryPrepareViews(prepare: () => Promise<void> | undefined) {
  try {
    return prepare()?.catch(() => undefined)
  } catch {
    return undefined
  }
}

export function useBranchWorkspaceActions({
  currentWorkbench,
  prepareWorkspaceReturn,
  notifications,
  replaceWorkbench,
  rememberCreatedWorkspace,
  rememberCheckout,
  setHoveredTerminalBlockId,
  setSelectedTerminalBlockId,
  forgetWorkspaceTerminalStates
}: UseBranchWorkspaceActionsInput) {
  const { t } = useI18n()
  const notificationsRef = useRef(notifications)
  const publishedActionErrorsRef = useRef(new Map<string, PublishedWorkspaceActionError>())
  const translateRef = useRef(t)
  const currentActionOccurrenceIdsRef = useRef(new Map<string, string>())
  const selectionEpoch = useRef(0)
  const prepareRestoredViews = useRef<PrepareRestoredViews>(null)
  const pendingReturn = useRef<AbortController | null>(null)
  const appliedCheckoutEpochs = useRef(new Map<string, number>())
  const currentWorkbenchRef = useRef(currentWorkbench)
  useLayoutEffect(() => {
    currentWorkbenchRef.current = currentWorkbench
  }, [currentWorkbench])
  const currentSelectionAttemptRef = useRef<{
    readonly key: string
    readonly occurrenceId: string
    skippedSelection?: { projectId: string; workspaceId: string }
  } | null>(null)
  useLayoutEffect(
    () => () => {
      currentSelectionAttemptRef.current = null
      pendingReturn.current?.abort()
    },
    []
  )

  useEffect(() => {
    notificationsRef.current = notifications
    translateRef.current = t
  }, [notifications, t])

  useEffect(() => {
    for (const [key, published] of publishedActionErrorsRef.current) {
      if (publishedActionErrorsRef.current.get(key) !== published) continue

      const updated = notifications.update(
        published.notificationId,
        createWorkspaceActionErrorNotification(key, published, t)
      )
      if (!updated && publishedActionErrorsRef.current.get(key) === published) {
        publishedActionErrorsRef.current.delete(key)
      }
    }
  }, [notifications, t])

  const clearCurrentBlockSelection = useCallback(() => {
    setSelectedTerminalBlockId(null)
    setHoveredTerminalBlockId(null)
  }, [setHoveredTerminalBlockId, setSelectedTerminalBlockId])
  const dismissPublishedActionError = useCallback((key: string): void => {
    const published = publishedActionErrorsRef.current.get(key)
    publishedActionErrorsRef.current.delete(key)
    if (published) notificationsRef.current.dismiss(published.notificationId)
  }, [])
  const beginActionAttempt = useCallback(
    (key: string): string => {
      const occurrenceId = createWorkspaceActionOccurrenceId()
      currentActionOccurrenceIdsRef.current.set(key, occurrenceId)
      dismissPublishedActionError(key)
      return occurrenceId
    },
    [dismissPublishedActionError]
  )
  const settleCurrentActionAttempt = useCallback((key: string, occurrenceId: string): boolean => {
    if (currentActionOccurrenceIdsRef.current.get(key) !== occurrenceId) return false

    currentActionOccurrenceIdsRef.current.delete(key)
    return true
  }, [])
  const isCurrentActionAttempt = useCallback(
    (key: string, occurrenceId: string): boolean =>
      currentActionOccurrenceIdsRef.current.get(key) === occurrenceId,
    []
  )
  const completeActionAttempt = useCallback(
    (key: string, occurrenceId: string): void => {
      if (!settleCurrentActionAttempt(key, occurrenceId)) return
      dismissPublishedActionError(key)
    },
    [dismissPublishedActionError, settleCurrentActionAttempt]
  )
  const beginSelectionAttempt = useCallback(
    (key: string): string => {
      pendingReturn.current?.abort()
      pendingReturn.current = null
      selectionEpoch.current += 1
      const previous = currentSelectionAttemptRef.current
      if (
        previous &&
        currentActionOccurrenceIdsRef.current.get(previous.key) === previous.occurrenceId
      ) {
        currentActionOccurrenceIdsRef.current.delete(previous.key)
      }

      const occurrenceId = beginActionAttempt(key)
      currentSelectionAttemptRef.current = {
        key,
        occurrenceId,
        skippedSelection: previous?.skippedSelection
      }
      return occurrenceId
    },
    [beginActionAttempt]
  )
  const isCurrentSelectionAttempt = useCallback(
    (key: string, occurrenceId: string): boolean => {
      const current = currentSelectionAttemptRef.current
      return (
        current?.key === key &&
        current.occurrenceId === occurrenceId &&
        isCurrentActionAttempt(key, occurrenceId)
      )
    },
    [isCurrentActionAttempt]
  )
  const settleSelectionAttempt = useCallback(
    (key: string, occurrenceId: string): boolean => {
      if (!isCurrentSelectionAttempt(key, occurrenceId)) return false
      currentSelectionAttemptRef.current = null
      return settleCurrentActionAttempt(key, occurrenceId)
    },
    [isCurrentSelectionAttempt, settleCurrentActionAttempt]
  )
  const publishActionError = useCallback(
    ({
      error,
      fallbackKey,
      key,
      occurrenceId,
      titleKey
    }: {
      readonly error: unknown
      readonly fallbackKey: WorkspaceActionFallbackKey
      readonly key: string
      readonly occurrenceId: string
      readonly titleKey: WorkspaceActionTitleKey
    }): void => {
      if (!settleCurrentActionAttempt(key, occurrenceId)) return

      const descriptor = { error, fallbackKey, occurrenceId, titleKey }
      const notificationId = notificationsRef.current.notify(
        createWorkspaceActionErrorNotification(key, descriptor, translateRef.current)
      )
      if (notificationId) {
        publishedActionErrorsRef.current.set(key, { ...descriptor, notificationId })
      }
    },
    [settleCurrentActionAttempt]
  )

  // Main serializes selections. A superseded success still changes what a restart opens.
  const rememberSkippedSelection = useCallback((workbench: WorkbenchSnapshot) => {
    const pending = currentSelectionAttemptRef.current
    if (pending) {
      pending.skippedSelection = {
        projectId: workbench.project.id,
        workspaceId: workbench.graph.workspaceId
      }
    }
  }, [])
  const failSelection = useCallback(
    async (
      failure: Parameters<typeof publishActionError>[0]
    ): Promise<WorkspaceSelectionResult> => {
      const { key, occurrenceId } = failure
      if (!isCurrentSelectionAttempt(key, occurrenceId)) return 'superseded'
      const skipped = currentSelectionAttemptRef.current?.skippedSelection
      const visible = currentWorkbenchRef.current
      if (
        skipped &&
        visible &&
        (skipped.projectId !== visible.project.id ||
          skipped.workspaceId !== visible.graph.workspaceId)
      ) {
        try {
          const restored = await window.cleancode?.switchBranchWorkspace({
            projectDirectory: visible.project.directory,
            workspaceId: visible.graph.workspaceId
          })
          if (restored) rememberSkippedSelection(restored)
        } catch {
          // IPC records both failures. Keep the user's original action as the notification.
        }
        if (!isCurrentSelectionAttempt(key, occurrenceId)) return 'superseded'
      }
      currentSelectionAttemptRef.current = null
      publishActionError(failure)
      return 'failed'
    },
    [isCurrentSelectionAttempt, publishActionError, rememberSkippedSelection]
  )

  const selectWorkspaceWithResult = useCallback(
    async (
      workbench: WorkbenchSnapshot,
      workspaceId: string
    ): Promise<WorkspaceSelectionResult> => {
      const key = createWorkspaceActionKey(workbench.project.id, 'select', workspaceId)

      if (currentWorkbench?.project.id === workbench.project.id) {
        const selectedWorkspace = currentWorkbench.project.workspaces.find(
          (workspace) => workspace.workspaceId === workspaceId
        )

        if (selectedWorkspace?.isCurrent && !currentSelectionAttemptRef.current) {
          const occurrenceId = beginSelectionAttempt(key)
          settleSelectionAttempt(key, occurrenceId)
          dismissPublishedActionError(key)
          return 'selected'
        }
      }

      const occurrenceId = beginSelectionAttempt(key)

      const lifetime = new AbortController()
      pendingReturn.current = lifetime
      try {
        const prepared = tryPrepareViews(() =>
          prepareWorkspaceReturn?.(workbench.project.id, workspaceId, lifetime.signal)
        )
        const switchedWorkbench = await window.cleancode?.switchBranchWorkspace({
          projectDirectory: workbench.project.directory,
          workspaceId
        })

        if (!isCurrentSelectionAttempt(key, occurrenceId)) {
          if (switchedWorkbench) rememberSkippedSelection(switchedWorkbench)
          return 'superseded'
        }
        if (switchedWorkbench) {
          const restoring = tryPrepareViews(() =>
            prepareRestoredViews.current?.(switchedWorkbench, lifetime.signal)
          )
          if (prepared || restoring) {
            rememberSkippedSelection(switchedWorkbench)
            await Promise.all([prepared, restoring])
            if (!isCurrentSelectionAttempt(key, occurrenceId)) return 'superseded'
          }
          // Agent navigation can use the new canvas as soon as selection resolves.
          // Commit only the confirmed handoff, after IPC and terminal preparation.
          flushSync(() => {
            window.dispatchEvent(new CustomEvent(manualWorkspaceSelectionBrowserEventName))
            clearCurrentBlockSelection()
            replaceWorkbench(switchedWorkbench)
          })
        } else lifetime.abort()
        if (settleSelectionAttempt(key, occurrenceId)) dismissPublishedActionError(key)
        return switchedWorkbench ? 'selected' : 'failed'
      } catch (error) {
        lifetime.abort()
        return failSelection({
          error,
          fallbackKey: 'workspaceAction.selectFailed',
          key,
          occurrenceId,
          titleKey: 'workspaceAction.selectFailedTitle'
        })
      }
    },
    [
      clearCurrentBlockSelection,
      beginSelectionAttempt,
      currentWorkbench,
      dismissPublishedActionError,
      failSelection,
      isCurrentSelectionAttempt,
      prepareWorkspaceReturn,
      rememberSkippedSelection,
      replaceWorkbench,
      settleSelectionAttempt
    ]
  )
  const selectWorkspace = useCallback(
    async (workbench: WorkbenchSnapshot, workspaceId: string): Promise<void> => {
      await selectWorkspaceWithResult(workbench, workspaceId)
    },
    [selectWorkspaceWithResult]
  )

  const createBranchWorkspace = useCallback(
    async (
      workbench: WorkbenchSnapshot,
      branchName: string,
      options?: {
        readonly baseBranch?: string
        readonly selectWorkspace?: false
        readonly requestId: string
        readonly defaults?: WorkspaceDefaults
        readonly issueCommand?: StartIssueWorkspaceCommand
        readonly beforeCreate?: () => Promise<void>
      }
    ): Promise<WorkbenchSnapshot | undefined> => {
      const key = createWorkspaceActionKey(workbench.project.id, 'create')
      const occurrenceId = beginActionAttempt(key)
      const epoch = selectionEpoch.current
      const origin = currentWorkbenchRef.current

      try {
        // Preparatory saves belong to this intent too; later navigation must
        // supersede creation even before its IPC request has started.
        const { beforeCreate, ...commandOptions } = options ?? {}
        if (beforeCreate) await beforeCreate()
        const createdWorkbench = options?.issueCommand
          ? await window.cleancode?.startIssueWorkspace(options.issueCommand)
          : await window.cleancode?.createBranchWorkspace({
              projectDirectory: workbench.project.directory,
              branchName,
              ...commandOptions
            })

        if (!isCurrentActionAttempt(key, occurrenceId)) return
        if (!createdWorkbench) {
          completeActionAttempt(key, occurrenceId)
          return
        }

        if (options?.issueCommand || options?.baseBranch || options?.selectWorkspace === false) {
          const current = currentWorkbenchRef.current
          if (
            selectionEpoch.current === epoch &&
            current?.project.id === origin?.project.id &&
            current?.graph.workspaceId === origin?.graph.workspaceId
          ) {
            await selectWorkspaceWithResult(createdWorkbench, createdWorkbench.graph.workspaceId)
          }
          // Publish the row once navigation settles so new canvas actions have the correct scope.
          // A superseding user selection still receives the new workspace in its sidebar.
          rememberCreatedWorkspace(createdWorkbench)
        } else {
          clearCurrentBlockSelection()
          replaceWorkbench(createdWorkbench)
        }
        completeActionAttempt(key, occurrenceId)
        return createdWorkbench
      } catch (error) {
        publishActionError({
          error,
          fallbackKey: 'workspaceAction.createFailed',
          key,
          occurrenceId,
          titleKey: 'workspaceAction.createFailedTitle'
        })
      }
    },
    [
      beginActionAttempt,
      clearCurrentBlockSelection,
      completeActionAttempt,
      isCurrentActionAttempt,
      publishActionError,
      rememberCreatedWorkspace,
      replaceWorkbench,
      selectWorkspaceWithResult
    ]
  )

  const archiveBranchWorkspace = useCallback(
    async (
      workbench: WorkbenchSnapshot,
      workspaceId: string,
      lockedWorktreeConfirmation?: { readonly lockReason: string | null }
    ): Promise<void> => {
      const key = createWorkspaceActionKey(workbench.project.id, 'archive', workspaceId)
      const occurrenceId = beginActionAttempt(key)

      try {
        const archivedWorkbench = await window.cleancode?.archiveBranchWorkspace({
          projectDirectory: workbench.project.directory,
          workspaceId,
          ...(lockedWorktreeConfirmation ? { lockedWorktreeConfirmation } : {})
        })

        if (!isCurrentActionAttempt(key, occurrenceId)) return
        if (archivedWorkbench) {
          forgetWorkspaceTerminalStates(workbench.project.id, workspaceId)
          clearCurrentBlockSelection()
          replaceWorkbench(archivedWorkbench)
        }
        completeActionAttempt(key, occurrenceId)
      } catch (error) {
        publishActionError({
          error,
          fallbackKey: 'workspaceAction.archiveFailed',
          key,
          occurrenceId,
          titleKey: 'workspaceAction.archiveFailedTitle'
        })
      }
    },
    [
      beginActionAttempt,
      clearCurrentBlockSelection,
      completeActionAttempt,
      isCurrentActionAttempt,
      replaceWorkbench,
      publishActionError,
      forgetWorkspaceTerminalStates
    ]
  )

  const checkoutMainBranch = useCallback(
    async (workbench: WorkbenchSnapshot, branchName: string): Promise<void> => {
      const key = createWorkspaceActionKey(workbench.project.id, 'checkout-main')
      const occurrenceId = beginSelectionAttempt(key)
      const epoch = selectionEpoch.current

      try {
        const checkedOutWorkbench = await window.cleancode?.checkoutMainWorkspaceBranch({
          projectDirectory: workbench.project.directory,
          branchName
        })

        if (checkedOutWorkbench) {
          const projectId = checkedOutWorkbench.project.id
          if ((appliedCheckoutEpochs.current.get(projectId) ?? 0) > epoch) return
          appliedCheckoutEpochs.current.set(projectId, epoch)
          if (!isCurrentSelectionAttempt(key, occurrenceId)) {
            rememberSkippedSelection(checkedOutWorkbench)
            rememberCheckout(workbench, checkedOutWorkbench)
            return
          }
          replaceWorkbench(checkedOutWorkbench)
        }
        if (settleSelectionAttempt(key, occurrenceId)) dismissPublishedActionError(key)
      } catch (error) {
        await failSelection({
          error,
          fallbackKey: 'workspaceAction.checkoutFailed',
          key,
          occurrenceId,
          titleKey: 'workspaceAction.checkoutFailedTitle'
        })
      }
    },
    [
      beginSelectionAttempt,
      dismissPublishedActionError,
      failSelection,
      isCurrentSelectionAttempt,
      rememberCheckout,
      rememberSkippedSelection,
      replaceWorkbench,
      settleSelectionAttempt
    ]
  )

  return {
    prepareRestoredViews,
    archiveBranchWorkspace,
    checkoutMainBranch,
    createBranchWorkspace,
    selectWorkspace,
    selectWorkspaceWithResult
  }
}

type WorkspaceAction = 'archive' | 'checkout-main' | 'create' | 'select'

function createWorkspaceActionKey(
  projectId: string,
  action: WorkspaceAction,
  workspaceId?: string
): string {
  return workspaceId
    ? `workspace:${projectId}:${workspaceId}:${action}`
    : `workspace:${projectId}:${action}`
}

function createWorkspaceActionOccurrenceId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `workspace-action-${Date.now()}-${Math.random()}`
}

function createWorkspaceActionErrorNotification(
  key: string,
  descriptor: Omit<PublishedWorkspaceActionError, 'notificationId'>,
  t: Translate
): AppNotificationInput {
  return {
    identity: { key, occurrenceId: descriptor.occurrenceId },
    kind: 'error',
    message: resolveUserFacingErrorMessage(descriptor.error, descriptor.fallbackKey, t),
    title: t(descriptor.titleKey)
  }
}
