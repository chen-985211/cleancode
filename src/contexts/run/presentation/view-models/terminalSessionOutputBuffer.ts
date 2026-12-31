import type { TerminalOutputEvent } from '../../application/ports/TerminalProcessPort'
import type { TerminalRunScope } from '../../domain/value-objects/TerminalRunScope'
import { isSameRunIdentity } from './terminalSessionRuntime'
import { findTerminalStateKeyBySession } from './terminalSessionStateSelectors'
import { appendTerminalOutputTail } from './terminalOutputTail'
import type { TerminalViewState } from './TerminalPresentationTypes'

export interface TerminalInputBuffer {
  readonly sessionId: string
  readonly input: string
  readonly timerId: number | null
}

export function appendTerminalOutput(
  states: Record<string, TerminalViewState>,
  event: TerminalOutputEvent,
  key = findTerminalStateKeyBySession(states, event.sessionId)
): Record<string, TerminalViewState> {
  if (!key || event.scope.owner?.kind === 'agent') return states
  const state = states[key]
  if (
    !state?.runIdentity ||
    state.sessionId !== event.sessionId ||
    !isSameRunIdentity(state.runIdentity, event.scope)
  ) {
    return states
  }
  return {
    ...states,
    [key]: { ...state, output: appendTerminalOutputTail(state.output, event.data) }
  }
}

export function bufferTerminalStartupOutput(
  outputs: Map<string, string>,
  event: TerminalOutputEvent
): void {
  outputs.set(
    event.sessionId,
    appendTerminalOutputTail(outputs.get(event.sessionId) ?? '', event.data)
  )
}

export function takeTerminalStartupOutput(
  outputs: Map<string, string>,
  scope: TerminalRunScope
): string {
  const output = outputs.get(scope.sessionId) ?? ''

  outputs.delete(scope.sessionId)
  return output
}
