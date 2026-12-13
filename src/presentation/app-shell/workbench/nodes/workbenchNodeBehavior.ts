import type { WorkspaceAgentSnapshot } from '../../../../contexts/agent/application/dto/WorkspaceAgentSnapshot'
import type { WorkbenchFlowNode } from '../../types/workbenchFlowNode'
import { resolveNodeSize } from './resolveNodeSize'

type NodesByType = { [N in WorkbenchFlowNode as N['type']]: N }
type DragEvent = MouseEvent | TouchEvent

interface DragCommands {
  moveWorkbenchNode(event: DragEvent, node: WorkbenchFlowNode): Promise<boolean | void>
  moveWorkspaceAgent(
    agent: WorkspaceAgentSnapshot,
    position: WorkbenchFlowNode['position'],
    size: { width: number; height: number }
  ): Promise<void>
  restoreLayout(node: WorkbenchFlowNode): void
}

interface NodeBehavior<N extends WorkbenchFlowNode> {
  source: string
  click: 'component' | 'title' | 'body'
  focusOnSelect: boolean
  commitDrag(node: N, event: DragEvent, commands: DragCommands): Promise<boolean | void>
}

const graphDrag: NodeBehavior<
  NodesByType['terminal'] | NodesByType['terminalGroup']
>['commitDrag'] = (node, event, commands) => commands.moveWorkbenchNode(event, node)

export const workbenchNodeBehaviors = {
  terminal: { source: 'workbench', click: 'component', focusOnSelect: true, commitDrag: graphDrag },
  terminalGroup: {
    source: 'workbench',
    click: 'title',
    focusOnSelect: true,
    commitDrag: graphDrag
  },
  agentConsole: {
    source: 'workbench',
    click: 'component',
    focusOnSelect: true,
    async commitDrag(node, _event, commands) {
      const { agent } = node.data
      try {
        await commands.moveWorkspaceAgent(agent, node.position, {
          width: resolveNodeSize(node.style?.width, agent.layout.size.width),
          height: resolveNodeSize(node.style?.height, agent.layout.size.height)
        })
      } catch (error) {
        commands.restoreLayout(node)
        throw error
      }
    }
  },
  diagram: {
    source: 'canvas-diagrams',
    click: 'body',
    focusOnSelect: false,
    commitDrag: (node) => node.data.move(node.position)
  },
  image: {
    source: 'canvas-images',
    click: 'body',
    focusOnSelect: false,
    commitDrag: (node) => node.data.move(node.position)
  }
} as const satisfies { [K in keyof NodesByType]: NodeBehavior<NodesByType[K]> }

export type WorkbenchNodeSource = (typeof workbenchNodeBehaviors)[keyof NodesByType]['source']

export async function commitWorkbenchNodeDrop<K extends keyof NodesByType>(
  node: NodesByType[K] & { type: K },
  event: DragEvent,
  commands: DragCommands
): Promise<boolean> {
  const adapters: { [T in keyof NodesByType]: NodeBehavior<NodesByType[T]> } =
    workbenchNodeBehaviors
  return (await adapters[node.type].commitDrag(node, event, commands)) !== false
}
