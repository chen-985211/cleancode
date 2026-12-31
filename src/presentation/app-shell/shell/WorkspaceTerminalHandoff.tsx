import { useContext, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react'

import { useAgentProviderDescriptor } from '../../../contexts/agent/presentation/view-models/useAgentProviderCatalog'
import { TerminalRuntimeViewport } from '../../../contexts/run/presentation/components/TerminalRuntimeViewport'
import type { TerminalViewState } from '../../../contexts/run/presentation/view-models/TerminalPresentationTypes'
import { useTerminalSurfaceRegistry } from '../../../contexts/run/presentation/terminal-surface/useTerminalSurfaceRegistry'
import { AgentSessionBindingContext } from '../coordinators/agentSessionBindingContext'
import type { AgentSessionBinding } from '../coordinators/agentSessionBindingStore'
import { useAgentTerminalView } from '../coordinators/useAgentTerminalView'
import type { PrepareRestoredViews } from '../coordinators/useBranchWorkspaceActions'
import {
  createWorkspaceKey,
  noop,
  type AgentTerminalMeasurement
} from '../workbench/nodes/agent/agentConsoleModel'

type ReturningView = (
  | { readonly binding: AgentSessionBinding }
  | { readonly session: TerminalViewState; readonly name: string }
) & {
  readonly key: string
  readonly viewport: { width: number; height: number }
}

type IncomingConsole = ReturningView & {
  readonly measured: () => void
  readonly complete: () => void
}
const preparationIdleMs = 450
type ReadSession = (
  projectId: string,
  workspaceId: string,
  blockId: string
) => TerminalViewState | undefined

// The parent key changes in the same commit as the canvas. Cleanup parks each restored
// lease before the incoming console's layout effect claims it, ahead of cache trimming.
export function WorkspaceTerminalHandoff({
  ref,
  readSession
}: {
  ref: Ref<PrepareRestoredViews>
  readSession?: ReadSession
}) {
  const registry = useTerminalSurfaceRegistry()
  const bindings = useContext(AgentSessionBindingContext)
  const [incoming, setIncoming] = useState<readonly IncomingConsole[]>([])
  const cancel = useRef<() => void>(noop)
  useLayoutEffect(() => () => cancel.current(), [])
  useImperativeHandle(
    ref,
    () => (target, signal) => {
      const workspace = target.project.workspaces.find(
        (item) => item.workspaceId === target.graph.workspaceId
      )
      if (!registry || !workspace || signal.aborted) return
      const missing: ReturningView[] = []
      for (const agent of target.agents ?? []) {
        const key = createWorkspaceKey(target, workspace, agent.agentId)
        const binding = key && bindings?.read(key, agent)
        const identity = binding && binding.session.runtime.terminal.viewIdentity
        if (!binding || !identity || registry.hasLiveView(identity)) continue
        const viewport = bindings?.scrollBookmark(binding.workspaceKey, identity)?.viewport
        if (viewport) missing.push({ key: binding.workspaceKey, binding, viewport })
      }
      const { workspaceId, terminalGroups, blocks } = target.graph
      const hidden = new Set(
        terminalGroups.flatMap((group) => (group.isCollapsed ? group.memberBlockIds : []))
      )
      for (const block of blocks) {
        if (block.isCollapsed || hidden.has(block.id)) continue
        const session = readSession?.(target.project.id, workspaceId, block.id)
        const run = session?.runIdentity
        if (
          !run ||
          session.status !== 'running' ||
          run.projectId !== target.project.id ||
          run.workspaceId !== workspaceId ||
          run.blockId !== block.id ||
          run.sessionId !== session.sessionId ||
          registry.hasLiveView(run)
        )
          continue
        const viewport = registry.viewportForReturn(run)
        if (viewport) missing.push({ key: run.sessionId, session, name: block.name, viewport })
      }
      if (!missing.length) return
      return new Promise<void>((done) => {
        const pending = new Set(missing)
        const finish = () => {
          clearTimeout(idle)
          clearTimeout(deadline)
          pending.clear()
          done()
        }
        const release = () => {
          signal.removeEventListener('abort', interrupt)
          cancel.current = noop
          finish()
        }
        const interrupt = () => {
          setIncoming([])
          release()
        }
        // Renderers initialize in separate idle turns. Give a newly fitted or painted
        // console time to finish its siblings, but never wait indefinitely for a slow CLI.
        const deadline = setTimeout(finish, 3 * preparationIdleMs)
        let idle = setTimeout(finish, preparationIdleMs)
        const progress = () => {
          clearTimeout(idle)
          idle = setTimeout(finish, preparationIdleMs)
        }
        cancel.current = release
        signal.addEventListener('abort', interrupt, { once: true })
        setIncoming(
          missing.map((item) => {
            let measured = false
            return {
              ...item,
              measured: () => {
                if (measured || !pending.has(item)) return
                measured = true
                progress()
              },
              complete: () => {
                if (!pending.delete(item)) return
                if (pending.size) progress()
                else finish()
              }
            }
          })
        )
      })
    },
    [bindings, readSession, registry]
  )

  return incoming.map((item) => (
    <div
      key={item.key}
      inert
      aria-hidden="true"
      className={
        'binding' in item
          ? 'terminal-theme-projection terminal-theme-projection--measured'
          : undefined
      }
      data-terminal-source-theme={
        'binding' in item ? item.binding.session.terminalSourceTheme : undefined
      }
      style={{
        ...item.viewport,
        position: 'fixed',
        inset: 0,
        opacity: 0,
        pointerEvents: 'none',
        contain: 'strict'
      }}
    >
      {'binding' in item ? (
        <IncomingAgent binding={item.binding} measured={item.measured} complete={item.complete} />
      ) : (
        <TerminalRuntimeViewport
          session={item.session}
          blockName={item.name}
          isInputDisabled
          focusRequestId={0}
          onPrepared={item.complete}
          onRestart={noop}
          onInput={noop}
          onDimensionsChange={item.measured}
        />
      )}
    </div>
  ))
}

function IncomingAgent({
  binding,
  measured,
  complete
}: {
  binding: AgentSessionBinding
  measured: () => void
  complete: () => void
}) {
  const terminalElementRef = useRef<HTMLDivElement>(null)
  const dimensionsRef = useRef<AgentTerminalMeasurement>(null)
  const { descriptor } = useAgentProviderDescriptor(binding.session.providerId)
  useAgentTerminalView({
    dimensionsRef,
    terminalElementRef,
    colorPairs: descriptor?.terminalColorPairs,
    enabled: true,
    session: binding.session,
    workspaceKey: binding.workspaceKey,
    onPrepared: complete,
    onDimensionsChange: measured
  })
  return <div className="agent-terminal-viewport" ref={terminalElementRef} />
}
