import { useCallback, useRef, useState, type SetStateAction } from 'react'
import type { TerminalOutputEvent } from '../../application/ports/TerminalProcessPort'
import type { TerminalStateStore, TerminalViewState } from './TerminalPresentationTypes'
import { createTerminalStateStore } from './terminalStateStore'
import { appendTerminalOutput } from './terminalSessionOutputBuffer'
import { isSameRunIdentity } from './terminalSessionRuntime'
import { findTerminalStateKeyBySession } from './terminalSessionStateSelectors'
import { createTerminalStateKey } from './terminalSessionWorkspaceMigration'

type States = Record<string, TerminalViewState>

// Keep one bounded projection. Only lifecycle changes invalidate the shell.
// Text goes straight to its transcript and is replayed on (re)mount.
export function useTerminalSessionProjection() {
  const [terminalStatesByKey, setStates] = useState<States>({})
  const terminalStatesRef = useRef(terminalStatesByKey)
  const readSession = useCallback(
    (projectId: string, workspaceId: string, blockId: string) =>
      terminalStatesRef.current[createTerminalStateKey(projectId, workspaceId, blockId)],
    []
  )
  const updateTerminalStates = useCallback((action: SetStateAction<States>) => {
    const current = terminalStatesRef.current
    const next = typeof action === 'function' ? action(current) : action
    if (current === next) return
    terminalStatesRef.current = next
    setStates(next)
  }, [])

  const [listeners] = useState(() => new Map<string, Set<(state: TerminalViewState) => void>>())
  const subscribeOutput = useCallback<NonNullable<TerminalStateStore['subscribeOutput']>>(
    (identity, accept) => {
      const deliver = (state: TerminalViewState) => {
        if (state.runIdentity && isSameRunIdentity(state.runIdentity, identity))
          accept(state.output)
      }
      const states = terminalStatesRef.current
      const key = findTerminalStateKeyBySession(states, identity.sessionId)
      if (key) deliver(states[key]!)
      const subscriptions = listeners.get(identity.sessionId) ?? new Set()
      listeners.set(identity.sessionId, subscriptions)
      subscriptions.add(deliver)
      return () => {
        if (subscriptions.delete(deliver) && !subscriptions.size)
          listeners.delete(identity.sessionId)
      }
    },
    [listeners]
  )
  const publishOutput = useCallback(
    (event: TerminalOutputEvent) => {
      // Only unknown block runs need a startup buffer. Agents have their own view stream.
      if (event.scope.owner?.kind === 'agent') return true
      const current = terminalStatesRef.current
      const key = findTerminalStateKeyBySession(current, event.sessionId)
      if (!key) return false
      const next = appendTerminalOutput(current, event, key)
      if (current !== next) {
        terminalStatesRef.current = next
        listeners.get(event.sessionId)?.forEach((listener) => listener(next[key]!))
      }
      return true
    },
    [listeners]
  )
  const [terminalStateStore] = useState(() => ({ ...createTerminalStateStore(), subscribeOutput }))
  return {
    terminalStatesByKey,
    readSession,
    terminalStatesRef,
    terminalStateStore,
    updateTerminalStates,
    publishOutput
  }
}
