import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { AgentMaintenanceCommand } from '../../contexts/agent/application/dto/AgentMaintenance'
import { ManageAgentProvidersUseCase } from '../../contexts/agent/application/use-cases/ManageAgentProvidersUseCase'
import { NodeAgentPackages } from '../../contexts/agent/infrastructure/providers/maintenance/NodeAgentPackages'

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
  const providers = contributions.map(({ descriptor }) => ({
    id: descriptor.id,
    executable: descriptor.launch!.executable
  }))
  const renderer = new URL(
    process.env.ELECTRON_RENDERER_URL ||
      pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../renderer/index.html')).href
  )
  const trusted = (url: string) => url.split(/[?#]/)[0] === renderer.href.split(/[?#]/)[0]
  const maintenance = new ManageAgentProvidersUseCase({
    providers,
    packages: new NodeAgentPackages(),
    inspect: (id) => agentProviderAvailability.inspect(id, { refresh: true }),
    preferences: () => agentProviderPreferencesRepository.load(),
    publish: (snapshot) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (
          !win.isDestroyed() &&
          !win.webContents.isDestroyed() &&
          trusted(win.webContents.getURL())
        ) {
          win.webContents.send('cleancode:agent-maintenance-changed', snapshot)
        }
      }
    }
  })
  return {
    agentMaintenance: {
      providerIds: providers.map(({ id }) => id),
      execute: (command: AgentMaintenanceCommand) => maintenance.execute(command),
      isTrustedSender: (event: unknown) => {
        const { sender, senderFrame } = event as IpcMainInvokeEvent
        return (
          !sender.isDestroyed() &&
          senderFrame === sender.mainFrame &&
          trusted(senderFrame.url) &&
          BrowserWindow.fromWebContents(sender) !== null
        )
      }
    },
    agentProviderRegistry,
    agentProviderPreferencesRepository,
    agentProviderAvailability,
    stopProviderProbes: () =>
      Promise.all([
        maintenance.dispose(),
        ...contributions.map(({ detector }) => detector.dispose?.())
      ]),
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
