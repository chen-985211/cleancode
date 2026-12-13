import { createCanvasArrangementError } from '../../application/errors/CanvasArrangementErrors'

import type {
  CanvasArrangementItemReference,
  CanvasArrangementSnapshot,
  CanvasLayerItemReference,
  CanvasStackSnapshot
} from '../../application/dto/CanvasArrangementSnapshot'
import { CanvasArrangement } from '../../domain/aggregates/CanvasArrangement'

export function parseCanvasArrangementStore(
  contents: string,
  path: string
): CanvasArrangementSnapshot {
  let parsed: unknown

  try {
    parsed = JSON.parse(contents)
  } catch (error) {
    if (error instanceof SyntaxError) corrupted(path)
    throw error
  }

  if (!isRecord(parsed) || !hasExactKeys(parsed, ['version', 'arrangement'])) {
    corrupted(path)
  }
  if (
    parsed.version !== 1 &&
    parsed.version !== 2 &&
    parsed.version !== 3 &&
    parsed.version !== 4 &&
    parsed.version !== 5 &&
    parsed.version !== 6
  ) {
    throw createCanvasArrangementError(
      'CANVAS_ARRANGEMENT_VERSION_UNSUPPORTED',
      'Unsupported canvas arrangement store version.',
      { path }
    )
  }

  try {
    return CanvasArrangement.fromSnapshot(
      validateArrangement(parsed.arrangement, parsed.version)
    ).toSnapshot()
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'CANVAS_ARRANGEMENT_VERSION_UNSUPPORTED'
    ) {
      throw error
    }
    corrupted(path)
  }
}

export function serializeCanvasArrangementStore(snapshot: CanvasArrangementSnapshot): string {
  return `${JSON.stringify({ version: 6, arrangement: { ...snapshot, layerOrder: snapshot.layerOrder ?? [] } }, null, 2)}\n`
}

function validateArrangement(
  value: unknown,
  version: 1 | 2 | 3 | 4 | 5 | 6
): CanvasArrangementSnapshot {
  if (
    !isRecord(value) ||
    !hasExactKeys(
      value,
      version >= 4
        ? ['projectId', 'workspaceId', 'stacks', 'layerOrder']
        : ['projectId', 'workspaceId', 'stacks']
    ) ||
    !isNonEmptyString(value.projectId) ||
    !isNonEmptyString(value.workspaceId) ||
    !Array.isArray(value.stacks) ||
    (version >= 4 && !Array.isArray(value.layerOrder))
  ) {
    throw new TypeError('Invalid canvas arrangement snapshot.')
  }

  return {
    projectId: value.projectId,
    workspaceId: value.workspaceId,
    layerOrder:
      version >= 4
        ? (value.layerOrder as unknown[]).map((item) => validateLayerItem(item, version))
        : [],
    stacks: value.stacks
      .map((stack) => validateStack(stack, version))
      .filter((stack): stack is CanvasStackSnapshot => stack !== null)
  }
}

function validateStack(value: unknown, version: 1 | 2 | 3 | 4 | 5 | 6): CanvasStackSnapshot | null {
  const keys = version === 2 ? ['id', 'anchor', 'items', 'presentation'] : ['id', 'anchor', 'items']
  if (
    !isRecord(value) ||
    !hasExactKeys(value, keys) ||
    !isNonEmptyString(value.id) ||
    !isPosition(value.anchor) ||
    (version === 2 && value.presentation !== 'spread' && value.presentation !== 'stacked') ||
    !Array.isArray(value.items)
  ) {
    throw new TypeError('Invalid canvas stack snapshot.')
  }
  const stack = {
    id: value.id,
    anchor: value.anchor,
    items: value.items.map(validateItem)
  }
  return version === 2 && value.presentation === 'spread' ? null : stack
}

function validateLayerItem(value: unknown, version: number): CanvasLayerItemReference {
  if (
    version >= 6 &&
    isRecord(value) &&
    value.kind === 'diagram' &&
    hasExactKeys(value, ['kind', 'diagramId']) &&
    isNonEmptyString(value.diagramId)
  )
    return { kind: 'diagram', diagramId: value.diagramId }
  if (
    version >= 5 &&
    isRecord(value) &&
    value.kind === 'image' &&
    hasExactKeys(value, ['kind', 'imageId']) &&
    isNonEmptyString(value.imageId)
  )
    return { kind: 'image', imageId: value.imageId }
  const item = validateItem(value)
  if (item.kind === 'workflow') throw new TypeError('Invalid canvas layer identity.')
  return item
}

function validateItem(value: unknown): CanvasArrangementItemReference {
  if (!isRecord(value)) throw new TypeError('Invalid canvas arrangement item.')

  if (
    value.kind === 'terminal' &&
    hasExactKeys(value, ['kind', 'terminalId']) &&
    isNonEmptyString(value.terminalId)
  ) {
    return { kind: value.kind, terminalId: value.terminalId }
  }
  if (
    value.kind === 'workflow' &&
    hasExactKeys(value, ['kind', 'terminalIds']) &&
    Array.isArray(value.terminalIds) &&
    value.terminalIds.every(isNonEmptyString)
  ) {
    return { kind: value.kind, terminalIds: value.terminalIds }
  }
  if (
    value.kind === 'combination' &&
    hasExactKeys(value, ['kind', 'terminalGroupId']) &&
    isNonEmptyString(value.terminalGroupId)
  ) {
    return { kind: value.kind, terminalGroupId: value.terminalGroupId }
  }
  if (
    value.kind === 'agent' &&
    hasExactKeys(value, ['kind', 'agentId']) &&
    isNonEmptyString(value.agentId)
  ) {
    return { kind: value.kind, agentId: value.agentId }
  }

  throw new TypeError('Invalid canvas arrangement item.')
}

function isPosition(value: unknown): value is { readonly x: number; readonly y: number } {
  return (
    isRecord(value) &&
    hasExactKeys(value, ['x', 'y']) &&
    typeof value.x === 'number' &&
    Number.isFinite(value.x) &&
    typeof value.y === 'number' &&
    Number.isFinite(value.y)
  )
}

function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  const allowedKeys = new Set(keys)
  return (
    Object.keys(record).length === keys.length &&
    Object.keys(record).every((key) => allowedKeys.has(key))
  )
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function corrupted(path: string): never {
  throw createCanvasArrangementError(
    'CANVAS_ARRANGEMENT_CORRUPTED',
    'Persisted canvas arrangement is corrupted.',
    { path }
  )
}
