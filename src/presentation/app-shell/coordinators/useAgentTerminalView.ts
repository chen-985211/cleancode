import { useTerminalFilePreviewSource } from '../../../contexts/run/presentation/terminal-surface/terminalFilePreviewSource'
import { useTerminalSearch } from '../../../contexts/run/presentation/components/useTerminalSearch'
import { useContext, useLayoutEffect, useRef, type MutableRefObject } from 'react'

import type {
  AgentSessionInput,
  AgentSessionSnapshot
} from '../../../contexts/agent/application/dto/AgentSessionProtocol'
import type { AgentProviderDescriptor } from '../../../contexts/agent/application/ports/AgentProviderContribution'
import { pasteAgentPrompt, type AgentPromptDraft } from './agentPromptPaste'
import { AgentSessionBindingContext } from './agentSessionBindingContext'
import { bindTerminalSurfaceAttachmentIdentity } from '../../../contexts/run/presentation/terminal-surface/terminalSurfaceAttachmentIdentity'
import {
  attachTerminalViewWithRetry,
  releaseTerminalViewAfterRestore,
  restoreTerminalViewWithRetry
} from '../../../contexts/run/presentation/terminal-surface/terminalViewAttachment'
import { createTerminalXtermSurface } from '../../../contexts/run/presentation/terminal-surface/terminalXtermSurface'
import type { TerminalColorPair } from '../../../contexts/run/presentation/terminal-surface/terminalTheme'
import type { TerminalSurface } from '../../../contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'
import { useTerminalSurfaceRegistry } from '../../../contexts/run/presentation/terminal-surface/useTerminalSurfaceRegistry'
import type { AgentTerminalMeasurement } from '../workbench/nodes/agent/agentConsoleModel'
import type { TerminalDimensions } from '../../../contexts/run/presentation/view-models/TerminalPresentationTypes'

const terminalInputBatchWindowMs = 16
export type AgentPromptWriter = (
  draft: AgentPromptDraft,
  launch: NonNullable<AgentSessionInput['expectedLaunch']>,
  submit: boolean
) => Promise<void>

export function useAgentTerminalView({
  dimensionsRef,
  colorPairs,
  imagePasteLabel,
  enabled,
  session,
  terminalElementRef,
  workspaceKey,
  onStaleView,
  onPrepared,
  onDimensionsChange
}: {
  readonly colorPairs?: readonly TerminalColorPair[]
  readonly imagePasteLabel?: AgentProviderDescriptor['capabilities']['imagePasteLabel']
  readonly dimensionsRef: MutableRefObject<AgentTerminalMeasurement | null>
  readonly enabled: boolean
  readonly session: AgentSessionSnapshot | null
  readonly terminalElementRef: MutableRefObject<HTMLDivElement | null>
  readonly workspaceKey: string | null
  readonly onPrepared?: () => void
  readonly onStaleView?: () => boolean
  readonly onDimensionsChange: (dimensions: TerminalDimensions) => void
}) {
  const terminalFilePreviewSource = useTerminalFilePreviewSource()
  const activeSurface = useRef<TerminalSurface | null>(null)
  const imageLabelRef = useRef(imagePasteLabel)
  imageLabelRef.current = imagePasteLabel
  const promptWriter = useRef<AgentPromptWriter | null>(null)
  const surfaceRegistry = useTerminalSurfaceRegistry()
  const bindings = useContext(AgentSessionBindingContext)
  const identity = session?.runtime.terminal.viewIdentity
  const runtimeSessionId = session?.sessionId ?? null
  const terminalSourceTheme = session?.terminalSourceTheme
  const onDimensionsChangeRef = useRef(onDimensionsChange)
  onDimensionsChangeRef.current = onDimensionsChange
  const identityKey = identity
    ? [identity.sessionId, identity.runId, identity.generation].join('\0')
    : null

  const { search, openSearch, setSearchResults } = useTerminalSearch(activeSurface, identityKey)

  useLayoutEffect(() => {
    const element = terminalElementRef.current
    const api = window.cleancode
    if (!enabled || !element || !workspaceKey) {
      return undefined
    }

    if (!identity || !runtimeSessionId) {
      const measurementSurface = createTerminalXtermSurface()
      measurementSurface.attach({
        element,
        isResizeSuspended: false,
        onDimensionsChange: (dimensions) => {
          dimensionsRef.current = { dimensions, workspaceKey }
          onDimensionsChangeRef.current(dimensions)
        },
        onInput: () => undefined,
        onOpenLink: () => undefined,
        onOpenSearch: () => undefined,
        onRestoreRequired: () => undefined,
        onSearchResultsChange: () => undefined
      })
      const releaseAttachmentIdentity = bindTerminalSurfaceAttachmentIdentity(element, null)
      return () => {
        releaseAttachmentIdentity()
        measurementSurface.detach(element)
        measurementSurface.dispose()
      }
    }

    if (!surfaceRegistry || !api?.attachTerminalView) return undefined

    const lease = surfaceRegistry.create(identity, () =>
      createTerminalXtermSurface(terminalSourceTheme)
    )
    const surface = lease.surface
    activeSurface.current = surface
    let isReleased = false
    const inputLifetime = new AbortController()
    let viewState: 'restoring' | 'ready' | 'failed' = lease.retained ? 'ready' : 'restoring'
    // A prepared viewport can be fitted before it owns the PTY resize.
    let currentDimensions = lease.retained
      ? (lease.sessionDimensions ?? surface.dimensions)
      : undefined
    let pendingDimensions: TerminalDimensions | undefined
    const resize = (dimensions: TerminalDimensions) => {
      if (onPrepared) return
      if (
        currentDimensions?.columns === dimensions.columns &&
        currentDimensions.rows === dimensions.rows
      )
        return
      currentDimensions = dimensions
      void api.resizeAgentSession({ ...dimensions, sessionId: runtimeSessionId }).catch(() => {
        if (currentDimensions === dimensions) currentDimensions = undefined
      })
    }
    let restoreTail = Promise.resolve()
    let pendingInput = ''
    let inputTimer: number | null = null
    let inputWriteTail = Promise.resolve()
    const flushInput = (): void => {
      inputTimer = null
      if (isReleased || viewState !== 'ready') return
      const input = pendingInput
      pendingInput = ''
      if (!input) return
      inputWriteTail = inputWriteTail
        .catch(() => undefined)
        .then(() => api.writeAgentSession({ input, sessionId: runtimeSessionId }))
        .catch(() => undefined)
    }
    const enqueueInput = (input: string): void => {
      if (isReleased || viewState === 'failed') return
      pendingInput += input
      if (viewState === 'ready')
        inputTimer ??= window.setTimeout(flushInput, terminalInputBatchWindowMs)
    }
    promptWriter.current = (draft, expectedLaunch, submit) => {
      if (inputTimer !== null) window.clearTimeout(inputTimer)
      flushInput()
      const write = async (input: string) => {
        if (isReleased) throw new Error('Agent view was released.')
        await api.writeAgentSession({ input, sessionId: runtimeSessionId, expectedLaunch })
      }
      const operation = inputWriteTail.then(async () => {
        if (isReleased || viewState !== 'ready') throw new Error('Agent view is unavailable.')
        await pasteAgentPrompt(draft, {
          surface,
          signal: inputLifetime.signal,
          imagePasteLabel: imageLabelRef.current,
          write,
          submit
        })
        if (!isReleased) surface.focus()
      })
      inputWriteTail = operation.catch(() => undefined)
      return operation
    }
    const rejectView = () => {
      if (!isReleased) onPrepared?.()
      viewState = 'failed'
      pendingInput = ''
    }
    const requestRestore = (): void => {
      viewState = 'restoring'
      restoreTail = restoreTail
        .then(async () => {
          if (isReleased) return
          const result = await restoreTerminalViewWithRetry({
            isCancelled: () => isReleased,
            loadSnapshot: async () => {
              const snapshot = await attachTerminalViewWithRetry({
                attach: () => api.attachTerminalView({ ...identity, viewId: lease.viewId }),
                isCancelled: () => isReleased,
                onMissing: onStaleView,
                onStale: onStaleView
              })
              return snapshot?.restoreMarker.viewId === lease.viewId ? snapshot : null
            },
            restore: (snapshot) => {
              currentDimensions = snapshot.dimensions
              return surface.restore(snapshot)
            }
          })
          if (isReleased || result !== 'ready') return rejectView()
          viewState = 'ready'
          if (pendingDimensions) {
            resize(pendingDimensions)
            pendingDimensions = undefined
          }
          if (pendingInput && inputTimer === null) flushInput()
        })
        .catch(rejectView)
    }

    surface.attach({
      element,
      restoreAfterRendererReady: true,
      onPresented: onPrepared,
      scrollBookmark: bindings?.scrollBookmark(workspaceKey, identity),
      resume: lease.retained,
      preview: terminalFilePreviewSource({ ...identity, viewId: lease.viewId }),
      isResizeSuspended: false,
      onDimensionsChange: (dimensions) => {
        dimensionsRef.current = { dimensions, workspaceKey }
        onDimensionsChangeRef.current(dimensions)
        if (viewState === 'ready') resize(dimensions)
        else pendingDimensions = dimensions
      },
      onInput: enqueueInput,
      onOpenLink: (rawTarget) => {
        if (isReleased || !api.openTerminalLink) return
        void api
          .openTerminalLink({ ...identity, viewId: lease.viewId, rawTarget })
          .catch(() => undefined)
      },
      onOpenSearch: openSearch,
      onRestoreRequired: requestRestore,
      onSearchResultsChange: setSearchResults
    })
    const releaseAttachmentIdentity = bindTerminalSurfaceAttachmentIdentity(
      element,
      identity.sessionId
    )
    if (!lease.retained) requestRestore()

    return () => {
      activeSurface.current = null
      promptWriter.current = null
      if (inputTimer !== null) window.clearTimeout(inputTimer)
      // Commit already accepted keystrokes to this exact session before releasing its view.
      flushInput()
      isReleased = true
      inputLifetime.abort()
      pendingInput = ''
      releaseAttachmentIdentity()
      if (
        viewState === 'ready' &&
        surfaceRegistry.retain(lease.viewId, {
          sessionDimensions: currentDimensions,
          detach: () => api.detachTerminalView({ ...identity, viewId: lease.viewId }),
          onInput: (input) => {
            void api
              .writeAgentSession({ input, sessionId: runtimeSessionId })
              .catch(() => undefined)
          }
        })
      )
        return
      surface.detach(element)
      releaseTerminalViewAfterRestore({
        restored: restoreTail,
        detach: () => api.detachTerminalView({ ...identity, viewId: lease.viewId }),
        release: (retain) => surfaceRegistry.release(lease.viewId, { retain })
      })
    }
  }, [
    bindings,
    dimensionsRef,
    enabled,
    identityKey,
    onPrepared,
    onStaleView,
    openSearch,
    setSearchResults,
    runtimeSessionId,
    surfaceRegistry,
    terminalElementRef,
    terminalFilePreviewSource,
    terminalSourceTheme,
    workspaceKey
  ])

  // The terminal outlives its foreground CLI. A returned shell owns its colors.
  useLayoutEffect(() => {
    activeSurface.current?.setColorPairs?.(
      session?.runtime.launch.status === 'running' ? colorPairs : undefined
    )
  })
  return { promptWriter, search }
}
