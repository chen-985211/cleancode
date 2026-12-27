import type { AgentToolCategories } from '../../domain/value-objects/AgentToolCategories'
import type {
  AgentPermissionMode,
  AgentProviderOverrideSnapshot,
  AgentProviderPreferencesSnapshot
} from '../../domain/aggregates/AgentProviderPreferences'
import { AgentProviderPreferences } from '../../domain/aggregates/AgentProviderPreferences'
import type { AgentProviderPreferencesRepository } from '../ports/AgentProviderPreferencesRepository'
import type { AgentProviderRegistryPort } from '../ports/AgentProviderRegistryPort'

export interface UpdateAgentProviderPreferencesCommand {
  readonly defaultCleancodeMcpEnabled?: boolean
  readonly mcpToolCategories?: Omit<AgentToolCategories, 'todo'> & { readonly todo?: boolean }
  readonly defaultProviderId?: string | null
  readonly disabledProviderIds?: readonly string[]
  readonly permissionMode?: AgentPermissionMode
  readonly providerOverrides?: Readonly<Record<string, AgentProviderOverrideSnapshot>>
}

export class UpdateAgentProviderPreferencesUseCase {
  private tail: Promise<unknown> = Promise.resolve()
  constructor(
    private readonly repository: AgentProviderPreferencesRepository,
    private readonly providers: AgentProviderRegistryPort,
    private readonly updateCategories?: (categories: AgentToolCategories) => Promise<void>
  ) {}

  execute(
    command: UpdateAgentProviderPreferencesCommand
  ): Promise<AgentProviderPreferencesSnapshot> {
    const update = this.tail.then(() => this.save(command))
    this.tail = update.catch(() => undefined)
    return update
  }

  private async save(
    command: UpdateAgentProviderPreferencesCommand
  ): Promise<AgentProviderPreferencesSnapshot> {
    const current = await this.repository.load()
    if (command.defaultProviderId && command.defaultProviderId !== current.defaultProviderId) {
      this.providers.require(command.defaultProviderId)
    }
    const preferences = AgentProviderPreferences.restore({
      ...current,
      ...command,
      ...this.mergeProviderSettings(current, command),
      mcpToolCategories: { ...current.mcpToolCategories, ...command.mcpToolCategories },
      version: 1
    })
    const snapshot = preferences.toSnapshot()
    await this.repository.save(snapshot)
    if (
      command.mcpToolCategories &&
      (current.mcpToolCategories.todo !== snapshot.mcpToolCategories.todo ||
        current.mcpToolCategories.canvas !== snapshot.mcpToolCategories.canvas ||
        current.mcpToolCategories.collaboration !== snapshot.mcpToolCategories.collaboration)
    ) {
      await this.updateCategories?.(snapshot.mcpToolCategories)
    }
    return snapshot
  }

  private mergeProviderSettings(
    current: AgentProviderPreferencesSnapshot,
    command: UpdateAgentProviderPreferencesCommand
  ) {
    // The settings form replaces whole collections. Preserve unavailable entries as read-only.
    const registered = new Set(this.providers.listDescriptors().map(({ id }) => id))
    const inactiveIds = current.disabledProviderIds.filter((id) => !registered.has(id))
    const inactiveOverrides = Object.fromEntries(
      Object.entries(current.providerOverrides).filter(([id]) => !registered.has(id))
    )
    for (const id of command.disabledProviderIds ?? []) {
      if (!inactiveIds.includes(id)) this.providers.require(id)
    }
    for (const id of Object.keys(command.providerOverrides ?? {})) {
      if (!Object.hasOwn(inactiveOverrides, id)) this.providers.require(id)
    }
    return {
      disabledProviderIds: command.disabledProviderIds
        ? [...new Set([...command.disabledProviderIds, ...inactiveIds])]
        : current.disabledProviderIds,
      providerOverrides: command.providerOverrides
        ? { ...command.providerOverrides, ...inactiveOverrides }
        : current.providerOverrides
    }
  }
}
