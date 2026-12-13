import { useLayoutEffect, useSyncExternalStore, type RefObject } from 'react'
import type { AgentSessionSnapshot } from '../../../../../contexts/agent/application/dto/AgentSessionProtocol'
import type { DiagramScope } from '../../../../../contexts/canvas-diagram/application/CanvasDiagrams'
import type { AgentPromptWriter } from '../../../coordinators/useAgentTerminalView'

interface Destination extends DiagramScope {
  readonly id: string
  readonly name: string
  fill(text: string): Promise<void>
}
const listeners = new Set<() => void>()
let destinations: readonly Destination[] = []
function publish(next: readonly Destination[]) {
  destinations = next
  for (const changed of listeners) changed()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function useDiagramRecipients({ projectId, workspaceId }: DiagramScope) {
  const available = useSyncExternalStore(subscribe, () => destinations)
  return available.filter(
    (agent) => agent.projectId === projectId && agent.workspaceId === workspaceId
  )
}
export function useDiagramAgent(
  projectId: string | undefined,
  name: string,
  session: AgentSessionSnapshot | null,
  writer: RefObject<AgentPromptWriter | null>
) {
  const launch = session?.runtime.launch
  const launchId =
    session?.projectId === projectId &&
    session?.runtime.terminal.status === 'running' &&
    launch?.status === 'running'
      ? launch.launchId
      : null
  const generation = launch?.generation
  const workspaceId = session?.workspaceId
  const id = session?.agentId
  useLayoutEffect(() => {
    if (!projectId || !workspaceId || !id || !launchId || generation === undefined) return
    const agent: Destination = {
      projectId,
      workspaceId,
      id,
      name,
      async fill(text) {
        if (!destinations.includes(agent) || !writer.current)
          throw Error('Agent session unavailable.')
        await writer.current(
          { text, imagePaths: [], imageReferenceHeading: '' },
          { launchId, generation },
          false
        )
      }
    }
    publish([...destinations, agent])
    return () => publish(destinations.filter((entry) => entry !== agent))
  }, [projectId, workspaceId, id, name, session?.sessionId, launchId, generation, writer])
}
