import { MarkerType, type Edge } from '@xyflow/react'

import type {
  BlockGraphSnapshot,
  TerminalBlockSnapshot,
  TerminalGroupSnapshot
} from '../../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import {
  agentApprovalSourceHandleId,
  agentApprovalTargetHandleId
} from '../workbench/nodes/agent/agentApprovalHandles'
import { toAgentFlowNodeId } from './agentConsoleFlowNode'
import type {
  AgentApprovalNodeIntent,
  AgentToolApprovalPresentationRequest,
  AgentToolApprovalViewState
} from '../workbench/nodes/agent/agentToolApprovalTypes'
import { translate, type Translate } from '../../i18n/messages'

interface AgentApprovalPresentationBase {
  readonly agentNodeId: string
  readonly approval: AgentToolApprovalViewState
  readonly targetId: string
  readonly targetKind: 'terminal' | 'todo'
}

export type AgentApprovalPresentation =
  | (AgentApprovalPresentationBase & {
      readonly status: 'resolved'
      readonly targetKind: 'todo'
      readonly rows: Extract<
        AgentToolApprovalPresentationRequest['target'],
        { kind: 'todo_merge' }
      >['rows']
      readonly text?: string
    })
  | (AgentApprovalPresentationBase & {
      readonly status: 'missing'
    })
  | (AgentApprovalPresentationBase & {
      readonly block: TerminalBlockSnapshot
      readonly containingGroup: TerminalGroupSnapshot | null
      readonly nameDetail?: string
      readonly isGroupProxy: boolean
      readonly status: 'resolved'
      readonly targetKind: 'terminal'
      readonly visibleTargetNodeId: string
    })

export interface AgentApprovalIntentEdgeData extends Record<string, unknown> {
  readonly label: string
  readonly phase: AgentToolApprovalViewState['phase']
}

export function resolveAgentApprovalPresentation(
  approval: AgentToolApprovalViewState | AgentToolApprovalPresentationRequest,
  graph: BlockGraphSnapshot | null,
  t: Translate = defaultTranslate
): AgentApprovalPresentation {
  const viewState = toApprovalViewState(approval)
  const request = viewState.request
  const agentNodeId = toAgentFlowNodeId(request.agentId)

  if (request.target.kind === 'todo_merge')
    return {
      agentNodeId,
      approval: viewState,
      status: 'resolved',
      targetKind: 'todo',
      targetId: request.target.rows[0]!.id,
      rows: request.target.rows,
      text: request.target.text
    }
  const targetId = request.target.blockId
  const block = graph?.blocks.find((candidate) => candidate.id === targetId)

  if (!graph || !block) {
    return {
      agentNodeId,
      approval: viewState,
      status: 'missing',
      targetId,
      targetKind: 'terminal'
    }
  }

  const containingGroup =
    graph.terminalGroups.find((group) => group.memberBlockIds.includes(block.id)) ?? null
  const isGroupProxy = containingGroup?.isCollapsed === true

  return {
    agentNodeId,
    approval: viewState,
    block,
    containingGroup,
    nameDetail: describeSameNameTerminal(block, graph.blocks, containingGroup, t),
    isGroupProxy,
    status: 'resolved',
    targetId,
    targetKind: 'terminal',
    visibleTargetNodeId: isGroupProxy && containingGroup ? containingGroup.id : block.id
  }
}

function describeSameNameTerminal(
  target: TerminalBlockSnapshot,
  blocks: BlockGraphSnapshot['blocks'],
  group: TerminalGroupSnapshot | null,
  t: Translate
): string | undefined {
  const namesakes = blocks.filter((block) => block.name === target.name)
  if (namesakes.length < 2) return

  const description = target.description.trim()
  if (
    description &&
    namesakes.every((block) => block.id === target.id || block.description.trim() !== description)
  ) {
    return description
  }

  // Use canvas reading order, keeping snapshot order for overlapping terminals.
  namesakes.sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
  const position = { index: namesakes.indexOf(target) + 1, count: namesakes.length }
  return group
    ? t('approval.namesakeInGroup', { group: group.name, ...position })
    : t('approval.namesake', position)
}

export function createAgentApprovalIntentEdges(
  approvals: readonly AgentToolApprovalViewState[],
  graph: BlockGraphSnapshot | null,
  t: Translate = defaultTranslate
): Edge<AgentApprovalIntentEdgeData>[] {
  return approvals.flatMap((approval) => {
    const presentation = resolveAgentApprovalPresentation(approval, graph)

    if (presentation.status === 'missing' || presentation.targetKind === 'todo') return []

    return [
      {
        animated: approval.phase === 'approving',
        className: `agent-approval-intent-edge agent-approval-intent-edge--${approval.phase}`,
        data: {
          label: t('approval.edgeDelete'),
          phase: approval.phase
        },
        deletable: false,
        focusable: false,
        id: `approval:${approval.request.approvalId}`,
        markerEnd: {
          color: 'var(--cc-warning)',
          type: MarkerType.ArrowClosed
        },
        reconnectable: false,
        selectable: false,
        source: presentation.agentNodeId,
        sourceHandle: agentApprovalSourceHandleId,
        style: { stroke: 'var(--cc-warning)' },
        target: presentation.visibleTargetNodeId,
        targetHandle: agentApprovalTargetHandleId,
        type: 'approvalIntent'
      }
    ]
  })
}

export function createAgentApprovalNodeIntents(
  approvals: readonly AgentToolApprovalViewState[],
  graph: BlockGraphSnapshot | null
): ReadonlyMap<string, AgentApprovalNodeIntent> {
  const intents = new Map<string, AgentApprovalNodeIntent>()

  for (const approval of approvals) {
    const presentation = resolveAgentApprovalPresentation(approval, graph)

    if (presentation.status === 'missing' || presentation.targetKind === 'todo') continue
    intents.set(
      presentation.visibleTargetNodeId,
      presentation.isGroupProxy ? 'contains-delete' : 'delete'
    )
  }

  return intents
}

function toApprovalViewState(
  approval: AgentToolApprovalViewState | AgentToolApprovalPresentationRequest
): AgentToolApprovalViewState {
  return 'request' in approval ? approval : { phase: 'awaiting', request: approval }
}

const defaultTranslate: Translate = (key, variables) => translate('zh-CN', key, variables)
