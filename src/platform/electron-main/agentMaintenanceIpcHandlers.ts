import type {
  AgentMaintenanceCommand,
  AgentMaintenanceSnapshot
} from '../../contexts/agent/application/dto/AgentMaintenance'
import { createIpcError } from '../ipc/IpcError'
import { registerIpcHandler, type IpcMainLike } from '../ipc/registerIpcHandler'
import type { Logger } from '../logging/Logger'

function validCommand(input: unknown, ids: readonly string[]): input is AgentMaintenanceCommand {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !('type' in input))
    return false
  const size = Object.keys(input).length
  if (input.type === 'refresh' || input.type === 'check') return size === 1
  if (input.type !== 'install' && input.type !== 'update') return false
  if (size !== 2 || !('providerIds' in input)) return false
  const list = input.providerIds
  return (
    Array.isArray(list) &&
    list.length > 0 &&
    list.length <= ids.length &&
    (input.type !== 'install' || list.length === 1) &&
    new Set(list).size === list.length &&
    Array.from(list).every((id) => typeof id === 'string' && ids.includes(id))
  )
}

export function registerAgentMaintenanceIpc(input: {
  readonly ipcMain: IpcMainLike
  readonly logger: Logger
  readonly isTrustedSender: (event: unknown) => boolean
  readonly providerIds: readonly string[]
  readonly execute: (command: AgentMaintenanceCommand) => AgentMaintenanceSnapshot
}): void {
  registerIpcHandler({
    ipcMain: input.ipcMain,
    logger: input.logger,
    channel: 'cleancode:manage-agent-providers',
    operation: 'manageAgentProviders',
    scope: 'agent.providers',
    handler: (command, event) => {
      if (!input.isTrustedSender(event) || !validCommand(command, input.providerIds)) {
        throw createIpcError('INVALID_IPC_COMMAND', 'Invalid Agent maintenance command.')
      }
      return input.execute(command)
    }
  })
}
