import {
  defaultTerminalBlockSize,
  type ResizeTerminalBlockInput,
  type TerminalBlockSizeSnapshot,
  type TerminalBlockSnapshot,
  type TerminalConnectionSnapshot
} from '../aggregates/BlockGraphTypes'
import { normalizeTerminalBlockSize } from './BlockGraphNormalization'

export const defaultWorkflowTerminalSize = { width: 420, height: 280 }

export function compactTerminalDefault(size: TerminalBlockSizeSnapshot): TerminalBlockSizeSnapshot {
  const usesDefaultSize =
    (size.width === defaultTerminalBlockSize.width &&
      size.height === defaultTerminalBlockSize.height) ||
    (size.width === 560 && size.height === 340)
  return usesDefaultSize ? defaultWorkflowTerminalSize : size
}

export function terminalExpansionSize(
  block: TerminalBlockSnapshot,
  connections: readonly Pick<TerminalConnectionSnapshot, 'sourceBlockId' | 'targetBlockId'>[],
  mode: 'normalize' | 'expand' = 'normalize'
) {
  const size = mode === 'expand' ? defaultWorkflowTerminalSize : compactTerminalDefault(block.size)
  return size !== block.size &&
    connections.some((edge) => edge.sourceBlockId === block.id || edge.targetBlockId === block.id)
    ? size
    : block.size
}

export function resizedTerminalBlock(
  block: TerminalBlockSnapshot,
  input: ResizeTerminalBlockInput,
  connections: readonly TerminalConnectionSnapshot[]
): TerminalBlockSnapshot {
  const size = normalizeTerminalBlockSize(input.size)
  const expanding = block.isCollapsed && input.isCollapsed === false
  return {
    ...block,
    position: input.position,
    size: expanding ? terminalExpansionSize({ ...block, size }, connections, 'expand') : size,
    ...(input.isCollapsed === undefined ? {} : { isCollapsed: input.isCollapsed })
  }
}
