import type { AgentNavigationScope } from '../../contexts/agent/application/dto/WorkspaceAgentSnapshot'
import { createIpcError } from '../ipc/IpcError'

export function readAgentNavigationScopes(scopes: unknown): readonly AgentNavigationScope[] {
  if (!Array.isArray(scopes)) throw invalidNavigationScope()
  return Array.from(scopes, (scope: unknown) => {
    if (!isRecord(scope) || Object.keys(scope).length !== 2) throw invalidNavigationScope()
    return {
      projectId: readRequiredString(scope.projectId, 'projectId'),
      workspaceId: readRequiredString(scope.workspaceId, 'workspaceId')
    }
  })
}

function invalidNavigationScope() {
  return createIpcError('INVALID_IPC_COMMAND', 'Invalid Agent navigation scope.')
}

export function readRequiredString(value: unknown, fieldName: string): string {
  if (typeof value === 'string' && value.trim() === value && value.length > 0) return value
  throw createIpcError(
    'INVALID_IPC_COMMAND',
    `Invalid IPC command: ${fieldName} must be a non-empty string.`
  )
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
