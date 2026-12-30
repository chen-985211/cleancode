import { inputPreferences } from '../terminal-surface/inputPreferences'
import { useTerminalFilePreviewSource } from '../terminal-surface/terminalFilePreviewSource'
import { useTerminalSearch } from './useTerminalSearch'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FocusEvent
} from 'react'
import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowClockwise'

import type { TerminalRunIdentity } from '../../application/dto/TerminalRunEvent'
import type { TerminalSnapshot } from '../../application/dto/TerminalModelSnapshot'
import { TerminalThemeProjection } from './TerminalThemeProjection'
import {
  TerminalPasteController,
  analyzeTerminalPaste,
  quoteTerminalFilePaths,
  type TerminalPasteState
} from '../terminal-surface/terminalPaste'
import { bindTerminalSurfaceAttachmentIdentity } from '../terminal-surface/terminalSurfaceAttachmentIdentity'
import {
  createTerminalSurfaceKey,
  type TerminalSurface
} from '../terminal-surface/terminalSurfaceRegistry'
import { readTerminalSourceTheme } from '../terminal-surface/terminalTheme'
import {
  attachTerminalViewWithRetry,
  releaseTerminalViewAfterRestore,
  restoreTerminalViewWithRetry
} from '../terminal-surface/terminalViewAttachment'
import { createTerminalXtermSurface } from '../terminal-surface/terminalXtermSurface'
import { useTerminalSurfaceRegistry } from '../terminal-surface/useTerminalSurfaceRegistry'
import { appendTerminalOutputTail } from '../view-models/terminalOutputTail'
import type {
  TerminalDimensions,
  TerminalStateStore,
  TerminalViewState
} from '../view-models/TerminalPresentationTypes'
import { useI18n } from '../../../../presentation/i18n/useI18n'

export interface TerminalRuntimeViewportProps {
  readonly onPrepared?: () => void
  readonly subscribeOutput?: TerminalStateStore['subscribeOutput']
  readonly blockName: string
  readonly session: TerminalViewState
  readonly focusRequestId: number
  readonly isResizeSuspended?: boolean
  readonly isInputDisabled?: boolean
  readonly onViewIdentityStale?: (identity: TerminalRunIdentity) => void
  readonly onRestart: () => void
  readonly onDimensionsChange: (dimensions: TerminalDimensions) => void
  readonly onInput: (input: string) => void
  readonly onPaste?: (input: string) => Promise<void>
}

type PendingPasteConfirmation =
  | { readonly kind: 'controls' | 'lines'; readonly text: string }
  | { readonly kind: 'files'; readonly text: string; readonly fileCount: number }

type PasteNotice = 'cancelled' | 'failed' | 'imageUnsupported' | 'pathUnavailable' | 'tooLarge'

const pasteNoticeMessages = {
  cancelled: 'terminal.paste.cancelled',
  failed: 'terminal.paste.failed',
  imageUnsupported: 'terminal.paste.imageUnsupported',
  pathUnavailable: 'terminal.paste.pathUnavailable',
  tooLarge: 'terminal.paste.tooLarge'
} as const

export function TerminalRuntimeViewport({
  blockName,
  onPrepared,
  session,
  subscribeOutput,
  focusRequestId,
  isResizeSuspended = false,
  isInputDisabled = false,
  onViewIdentityStale = () => undefined,
  onRestart,
  onDimensionsChange,
  onInput,
  onPaste = async () => undefined
}: TerminalRuntimeViewportProps) {
  const { t } = useI18n()
  const terminalFilePreviewSource = useTerminalFilePreviewSource()
  const surfaceRegistry = useTerminalSurfaceRegistry()
  const terminalElementRef = useRef<HTMLDivElement | null>(null)
  const outputTailElementRef = useRef<HTMLPreElement | null>(null)
  const surfaceRef = useRef<TerminalSurface | null>(null)
  const unboundSurfaceRef = useRef<{
    surface: TerminalSurface
    theme: ReturnType<typeof readTerminalSourceTheme>
  } | null>(null)
  const requestRestoreRef = useRef<() => void>(() => undefined)
  const outputTailRef = useRef(appendTerminalOutputTail('', session.output))
  const sessionRef = useRef(session)
  const onDimensionsChangeRef = useRef(onDimensionsChange)
  const onViewIdentityStaleRef = useRef(onViewIdentityStale)
  const onInputRef = useRef(onInput)
  const onPasteRef = useRef(onPaste)
  const isResizeSuspendedRef = useRef(isResizeSuspended)
  const isInputDisabledRef = useRef(isInputDisabled)
  const [hasLinkError, setHasLinkError] = useState(false)
  const [pasteState, setPasteState] = useState<TerminalPasteState>({ status: 'idle' })
  const [pendingPaste, setPendingPaste] = useState<PendingPasteConfirmation | null>(null)
  const [pasteNotice, setPasteNotice] = useState<PasteNotice | null>(null)
  const [restoreStatus, setRestoreStatus] = useState<'failed' | 'ready' | 'restoring'>('restoring')
  const terminalSourceTheme = session.terminalSourceTheme ?? readTerminalSourceTheme()
  const attachedSessionId = session.sessionId
  const surfaceIdentityKey = session.runIdentity
    ? createTerminalSurfaceKey(session.runIdentity)
    : null

  useLayoutEffect(() => {
    sessionRef.current = session
    onInputRef.current = onInput
    onPasteRef.current = onPaste
    onDimensionsChangeRef.current = onDimensionsChange
    onViewIdentityStaleRef.current = onViewIdentityStale
    isResizeSuspendedRef.current = isResizeSuspended
    isInputDisabledRef.current = isInputDisabled
  }, [
    isInputDisabled,
    isResizeSuspended,
    onDimensionsChange,
    onInput,
    onPaste,
    onViewIdentityStale,
    session
  ])

  const pasteIdentity = surfaceIdentityKey ?? attachedSessionId
  const [pasteOwner, setPasteOwner] = useState(pasteIdentity)
  if (pasteOwner !== pasteIdentity) {
    setPasteOwner(pasteIdentity)
    setPendingPaste(null)
  }
  const pasteControllerRef = useRef<TerminalPasteController | null>(null)
  useEffect(() => {
    const controller = new TerminalPasteController({
      write: (chunk) =>
        isInputDisabledRef.current ? Promise.resolve() : onPasteRef.current(chunk),
      onStateChange: (state) => {
        setPasteState(state)
        if (state.status === 'cancelled') setPasteNotice('cancelled')
        if (state.status === 'failed') setPasteNotice('failed')
      }
    })
    pasteControllerRef.current = controller
    return () => {
      controller.cancel()
      pasteControllerRef.current = null
    }
  }, [surfaceIdentityKey, attachedSessionId])

  useLayoutEffect(() => {
    const accept = (text: string) => {
      const tail = appendTerminalOutputTail('', text)
      outputTailRef.current = tail
      updateTranscript(outputTailElementRef.current, tail)
    }
    accept(session.output)
    const identity = sessionRef.current.runIdentity
    return identity ? subscribeOutput?.(identity, accept) : undefined
  }, [session.output, subscribeOutput, surfaceIdentityKey])

  useEffect(() => surfaceRef.current?.setResizeSuspended(isResizeSuspended), [isResizeSuspended])

  const focusTerminal = useCallback(() => {
    surfaceRef.current?.focus()
  }, [])
  const { openSearch, setSearchResults, search } = useTerminalSearch(surfaceRef, surfaceIdentityKey)
  const startPaste = useCallback((text: string) => {
    setPendingPaste(null)
    setPasteNotice(null)
    void pasteControllerRef.current
      ?.paste(text, {
        bracketedPasteMode: surfaceRef.current?.isBracketedPasteMode() ?? false
      })
      .catch(() => setPasteNotice('failed'))
  }, [])

  const pasteText = useCallback(
    (text: string) => {
      if (isInputDisabledRef.current) return
      if (!text) return
      const analysis = analyzeTerminalPaste(text)
      if (!analysis.accepted) {
        setPasteNotice('tooLarge')
        return
      }
      if (analysis.highRisk) {
        setPasteNotice(null)
        setPendingPaste({ kind: 'controls', text })
        return
      }
      if (inputPreferences().confirm && /[\n\r]/u.test(text)) {
        setPasteNotice(null)
        setPendingPaste({ kind: 'lines', text })
        return
      }
      startPaste(text)
    },
    [startPaste]
  )
  const handlePaste = useCallback(
    (event: ClipboardEvent<HTMLDivElement>) => {
      if ((event.target as Element).closest('.terminal-search')) return
      event.preventDefault()
      event.stopPropagation()
      if (isInputDisabled) return
      const files = Array.from(event.clipboardData.files)
      if (files.some((file) => file.type.startsWith('image/'))) {
        setPasteNotice('imageUnsupported')
        return
      }
      if (files.length > 0) {
        const paths = files.flatMap((file) => {
          try {
            const path = window.cleancode?.getPathForFile?.(file)
            return path ? [path] : []
          } catch {
            return []
          }
        })
        if (paths.length !== files.length) {
          setPasteNotice('pathUnavailable')
          return
        }
        setPasteNotice(null)
        setPendingPaste({
          kind: 'files',
          text: quoteTerminalFilePaths(paths),
          fileCount: paths.length
        })
        return
      }

      pasteText(event.clipboardData.getData('text/plain'))
    },
    [isInputDisabled, pasteText]
  )

  const focusTerminalFromViewportFocus = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      if (event.target === terminalElementRef.current) {
        focusTerminal()
      }
    },
    [focusTerminal]
  )

  useLayoutEffect(() => {
    if (isTestRuntime() || !terminalElementRef.current) {
      return undefined
    }

    const element = terminalElementRef.current
    const runIdentity = sessionRef.current.runIdentity ?? null
    const unbound = unboundSurfaceRef.current
    const reusable = unbound?.theme === terminalSourceTheme ? unbound : null
    unboundSurfaceRef.current = null
    if (unbound && !reusable) unbound.surface.dispose()
    const createSurface = () => reusable?.surface ?? createTerminalXtermSurface(terminalSourceTheme)
    const lease =
      runIdentity && surfaceRegistry ? surfaceRegistry.create(runIdentity, createSurface) : null
    const surface = lease?.surface ?? createSurface()
    if (reusable && surface !== reusable.surface) reusable.surface.dispose()
    const api = window.cleancode
    let isReleased = false
    // An inert incoming or parked host can't receive keystrokes. Its xterm
    // still owns protocol replies for this lease, independent of foreground focus.
    const replyToSession = (input: string) => {
      if (runIdentity && api?.writeTerminal)
        void api.writeTerminal({ sessionId: runIdentity.sessionId, input }).catch(() => undefined)
    }
    let hasAttachedView = Boolean(lease?.retained)
    let restoreTail = Promise.resolve()
    const pendingSurface =
      !runIdentity && !attachedSessionId ? { surface, theme: terminalSourceTheme } : null
    unboundSurfaceRef.current = pendingSurface

    surfaceRef.current = surface
    surface.attach({
      element,
      scrollBookmark:
        runIdentity && sessionRef.current.status === 'running'
          ? surfaceRegistry?.scrollBookmark(runIdentity)
          : undefined,
      onPresented: onPrepared,
      resume: lease?.retained,
      preview:
        runIdentity && lease
          ? terminalFilePreviewSource({ ...runIdentity, viewId: lease.viewId })
          : undefined,
      isResizeSuspended: isResizeSuspendedRef.current,
      onDimensionsChange: (dimensions) => onDimensionsChangeRef.current(dimensions),
      onInput: (input) => {
        if (isReleased) return
        if (onPrepared) replyToSession(input)
        else if (!isInputDisabledRef.current) onInputRef.current(input)
      },
      onOpenLink: (rawTarget) => {
        setHasLinkError(false)
        if (!runIdentity || !lease || !api?.openTerminalLink) return
        void api
          .openTerminalLink({ ...runIdentity, viewId: lease.viewId, rawTarget })
          .catch(() => setHasLinkError(true))
      },
      onOpenSearch: openSearch,
      onRestoreRequired: () => requestRestore(),
      onSearchResultsChange: setSearchResults
    })
    const releaseAttachmentIdentity = bindTerminalSurfaceAttachmentIdentity(
      element,
      attachedSessionId
    )

    const requestRestore = (): void => {
      // Measurement has no run snapshot. Preserve its fitted grid until the first
      // authoritative attach instead of resetting it to a synthetic 80-by-24 screen.
      if (pendingSurface) return
      hasAttachedView = false
      setRestoreStatus('restoring')
      restoreTail = restoreTail
        .catch(() => undefined)
        .then(async () => {
          if (isReleased) return
          try {
            const result = await restoreTerminalViewWithRetry({
              isCancelled: () => isReleased,
              loadSnapshot: async () => {
                const snapshot =
                  runIdentity && lease && api?.attachTerminalView
                    ? await attachTerminalViewWithRetry({
                        attach: () =>
                          api.attachTerminalView!({ ...runIdentity, viewId: lease.viewId }),
                        isCancelled: () => isReleased,
                        onStale: () => onViewIdentityStaleRef.current(runIdentity)
                      })
                    : createFallbackSnapshot(runIdentity, outputTailRef.current)

                if (
                  snapshot &&
                  lease &&
                  api?.attachTerminalView &&
                  snapshot.restoreMarker.viewId !== lease.viewId
                ) {
                  return null
                }
                return snapshot
              },
              restore: async (snapshot) => {
                const restoreResult = await surface.restore(snapshot)
                if (isReleased) return restoreResult
                outputTailRef.current = appendTerminalOutputTail(
                  '',
                  outputTailRef.current || snapshot.transcript
                )
                updateTranscript(outputTailElementRef.current, outputTailRef.current)
                return restoreResult
              }
            })
            if (!isReleased) {
              hasAttachedView = result === 'ready'
              setRestoreStatus(result === 'ready' ? 'ready' : 'failed')
              if (!hasAttachedView) onPrepared?.()
            }
          } catch {
            if (!isReleased) {
              setRestoreStatus('failed')
              onPrepared?.()
            }
          }
        })
      void restoreTail.catch(() => undefined)
    }

    requestRestoreRef.current = requestRestore
    if (lease?.retained) setRestoreStatus('ready')
    else requestRestore()

    return () => {
      isReleased = true
      if (requestRestoreRef.current === requestRestore) {
        requestRestoreRef.current = () => undefined
      }
      releaseAttachmentIdentity()
      if (surfaceRef.current === surface) surfaceRef.current = null
      if (
        hasAttachedView &&
        runIdentity &&
        lease &&
        api?.detachTerminalView &&
        typeof api.writeTerminal === 'function' &&
        surfaceRegistry?.retain(lease.viewId, {
          detach: () => api.detachTerminalView({ ...runIdentity, viewId: lease.viewId }),
          onInput: replyToSession
        })
      )
        return
      surface.detach(element)
      if (runIdentity && lease && api?.detachTerminalView) {
        releaseTerminalViewAfterRestore({
          restored: restoreTail,
          detach: () => api.detachTerminalView({ ...runIdentity, viewId: lease.viewId }),
          release: (retain) => surfaceRegistry?.release(lease.viewId, { retain })
        })
      } else if (lease) surfaceRegistry?.release(lease.viewId)
      else if (!pendingSurface) surface.dispose()
    }
  }, [
    attachedSessionId,
    onPrepared,
    openSearch,
    setSearchResults,
    terminalFilePreviewSource,
    surfaceIdentityKey,
    surfaceRegistry,
    terminalSourceTheme
  ])

  useEffect(
    () => () => {
      unboundSurfaceRef.current?.surface.dispose()
      unboundSurfaceRef.current = null
    },
    []
  )

  useEffect(() => {
    if (focusRequestId > 0) {
      focusTerminal()
    }
  }, [focusRequestId, focusTerminal])

  if (isTestRuntime()) {
    return (
      <pre
        className="terminal-fallback"
        ref={outputTailElementRef}
        aria-label={t('terminal.output', { blockName })}
        data-terminal-session-id={session.sessionId ?? ''}
      />
    )
  }

  return (
    <div
      className="terminal-output-shell nodrag nopan nowheel"
      onPointerDownCapture={(event) => {
        if (!(event.target as Element).closest('.terminal-search')) focusTerminal()
      }}
      onPasteCapture={handlePaste}
      onContextMenuCapture={(event) => {
        if (
          !inputPreferences().paste ||
          isInputDisabled ||
          pendingPaste ||
          (event.target as Element).closest('.terminal-search')
        )
          return
        event.stopPropagation()
        event.preventDefault()
        const request = window.cleancode?.requestTerminalPaste
        const owner = pasteControllerRef.current
        const viewport = terminalElementRef.current
        if (!request || !owner || !viewport) {
          setPasteNotice('failed')
          return
        }
        focusTerminal()
        // Native paste targets the focused element. Reject delivery if focus or session moved.
        const guard = (paste: globalThis.ClipboardEvent) => {
          if (owner === pasteControllerRef.current && viewport.contains(paste.target as Node))
            return
          paste.preventDefault()
          paste.stopImmediatePropagation()
        }
        window.addEventListener('paste', guard, true)
        void request()
          .catch(() => {
            if (owner === pasteControllerRef.current) setPasteNotice('failed')
          })
          .finally(() => window.removeEventListener('paste', guard, true))
      }}
    >
      {search}
      {hasLinkError ? (
        <div className="terminal-link-feedback" role="status">
          {t('terminal.link.openFailed')}
        </div>
      ) : null}
      {restoreStatus === 'failed' ? (
        <div role="alert">
          <button
            className="terminal-restore-failure"
            type="button"
            aria-label={t('terminal.action.restartEmpty')}
            title={t('terminal.action.restartEmptyDescription')}
            onClick={onRestart}
          >
            <span className="terminal-restore-failure__copy">
              {t('terminal.view.restoreFailed')}
            </span>
            <span className="terminal-restore-failure__icon" aria-hidden="true">
              <ArrowClockwiseIcon
                aria-hidden="true"
                data-icon-glyph="arrow-clockwise"
                data-icon-role="restart"
                data-icon-weight="bold"
                focusable="false"
                size={14}
                weight="bold"
              />
            </span>
          </button>
        </div>
      ) : null}
      {pendingPaste ? (
        <div
          className="terminal-paste-confirmation"
          role="alertdialog"
          aria-label={t('terminal.paste.confirmTitle')}
          onPointerDownCapture={(event) => event.stopPropagation()}
        >
          <p>
            {pendingPaste.kind === 'files'
              ? t('terminal.paste.confirmFiles', { count: pendingPaste.fileCount })
              : pendingPaste.kind === 'lines'
                ? t('settings.term.lines')
                : t('terminal.paste.confirmControls')}
          </p>
          <div>
            <button
              type="button"
              onClick={() => {
                setPendingPaste(null)
                focusTerminal()
              }}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                startPaste(pendingPaste.text)
                focusTerminal()
              }}
            >
              {t('terminal.paste.confirmAction')}
            </button>
          </div>
        </div>
      ) : null}
      {pasteState.status === 'pasting' ? (
        <div
          className="terminal-paste-progress"
          role="status"
          onPointerDownCapture={(event) => event.stopPropagation()}
        >
          <span>
            {t('terminal.paste.progress', {
              completed: pasteState.completedBytes,
              total: pasteState.totalBytes
            })}
          </span>
          <button type="button" onClick={() => pasteControllerRef.current?.cancel()}>
            {t('common.cancel')}
          </button>
        </div>
      ) : null}
      {pasteNotice ? (
        <div className="terminal-paste-notice" role="status">
          {t(pasteNoticeMessages[pasteNotice])}
        </div>
      ) : null}
      <TerminalThemeProjection
        sourceTheme={terminalSourceTheme}
        className={onPrepared ? 'terminal-theme-projection--measured' : undefined}
      >
        <div
          className="terminal-viewport nodrag nopan nowheel"
          ref={terminalElementRef}
          tabIndex={0}
          onFocus={focusTerminalFromViewportFocus}
        />
      </TerminalThemeProjection>
      <pre
        className="terminal-output-tail"
        ref={outputTailElementRef}
        aria-label={t('terminal.output', { blockName })}
        data-terminal-output-tail="true"
        data-terminal-session-id={session.sessionId ?? ''}
      />
    </div>
  )
}

function updateTranscript(element: HTMLElement | null, text: string) {
  if (!element) return
  const node = element.firstChild
  if (node) {
    if (node.nodeValue !== text) node.nodeValue = text
  } else if (text) {
    element.textContent = text
  }
}

function isTestRuntime(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom')
}

function createFallbackSnapshot(
  identity: NonNullable<TerminalViewState['runIdentity']> | null,
  output: string
): TerminalSnapshot {
  return {
    identity: identity
      ? {
          ...identity,
          projectDirectory: '',
          workspaceDirectory: '',
          gitBranch: null
        }
      : ({
          projectId: '',
          projectDirectory: '',
          workspaceId: '',
          workspaceDirectory: '',
          gitBranch: null,
          blockId: '',
          sessionId: '',
          runId: '',
          generation: 0
        } satisfies TerminalSnapshot['identity']),
    sequence: 0,
    scrollbackRows: 1000,
    unicodeVersion: '11',
    restoreMarker: { viewId: '', sequence: 0 },
    content: output,
    transcript: output,
    dimensions: { columns: 80, rows: 24 },
    title: '',
    workingDirectory: '',
    terminalSourceTheme: 'dark',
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
}
