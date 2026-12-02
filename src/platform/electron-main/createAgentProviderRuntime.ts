import { join } from 'node:path'

import { AgentProviderAvailabilityService } from '../../contexts/agent/application/services/AgentProviderAvailabilityService'
import { AgentProviderRegistry } from '../../contexts/agent/application/services/AgentProviderRegistry'
import { DiscoverCreatableAgentProvidersUseCase } from '../../contexts/agent/application/use-cases/DiscoverCreatableAgentProvidersUseCase'
import { GetAgentProviderPreferencesUseCase } from '../../contexts/agent/application/use-cases/GetAgentProviderPreferencesUseCase'
import { InspectAgentProviderUseCase } from '../../contexts/agent/application/use-cases/InspectAgentProviderUseCase'
import { ListAgentProvidersUseCase } from '../../contexts/agent/application/use-cases/ListAgentProvidersUseCase'
import { FileSystemAgentProviderPreferencesRepository } from '../../contexts/agent/infrastructure/persistence/FileSystemAgentProviderPreferencesRepository'
import { createBuiltinAgentProviderContributions } from '../../contexts/agent/infrastructure/providers/catalog/BuiltinAgentProviderCatalog'
import { NodeAgentProviderShellPathHydrator } from '../../contexts/agent/infrastructure/providers/shared/NodeAgentProviderShellPathHydrator'

export function createAgentProviderRuntime(appStateDirectory: string) {
  const contributions = createBuiltinAgentProviderContributions()
  const agentProviderRegistry = new AgentProviderRegistry(contributions)
  const agentProviderPreferencesRepository = new FileSystemAgentProviderPreferencesRepository(
    join(appStateDirectory, 'agent-provider-preferences.json')
  )
  const agentProviderAvailability = new AgentProviderAvailabilityService(
    agentProviderRegistry,
    new NodeAgentProviderShellPathHydrator({ platform: process.platform }),
    agentProviderPreferencesRepository
  )
  return {
    agentProviderRegistry,
    agentProviderPreferencesRepository,
    agentProviderAvailability,
    stopProviderProbes: () =>
      Promise.all(contributions.map(({ detector }) => detector.dispose?.())),
    getAgentProviderPreferencesUseCase: new GetAgentProviderPreferencesUseCase(
      agentProviderPreferencesRepository
    ),
    discoverCreatableAgentProvidersUseCase: new DiscoverCreatableAgentProvidersUseCase(
      agentProviderAvailability
    ),
    inspectAgentProviderUseCase: new InspectAgentProviderUseCase(agentProviderAvailability),
    listAgentProvidersUseCase: new ListAgentProvidersUseCase(agentProviderRegistry)
  }
}
