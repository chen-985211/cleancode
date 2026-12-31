import type {
  AgentProviderDescriptor,
  AgentProviderLaunchConfiguration,
  AgentProviderPermissionConfiguration,
  AgentTelemetryContribution
} from '../../../application/ports/AgentProviderContribution'
import type { DeclarativeTerminalCliSession } from '../terminal-cli/DeclarativeTerminalCliSession'
import {
  resumableTerminalCliCapabilities,
  TerminalCliAgentProviderContribution
} from '../terminal-cli/TerminalCliContribution'
import { catalogProviderIcons } from './CatalogProviderIcons'

interface CatalogTerminalCliProviderConfig {
  readonly displayName: string
  readonly documentationUrl: string
  readonly executable?: string
  readonly id: keyof typeof catalogProviderIcons
  readonly permission?: AgentProviderPermissionConfiguration
  readonly session: DeclarativeTerminalCliSession
  readonly telemetry?: AgentTelemetryContribution
}

export class CatalogTerminalCliProvider extends TerminalCliAgentProviderContribution {
  readonly descriptor: AgentProviderDescriptor

  constructor({
    id,
    displayName,
    documentationUrl,
    executable = id,
    permission,
    session,
    telemetry
  }: CatalogTerminalCliProviderConfig) {
    const launch: AgentProviderLaunchConfiguration = {
      defaultArguments: [],
      defaultEnvironment: {},
      executable,
      ...(permission ? { permission } : {})
    }
    super({ launch, providerId: id, session, telemetry }, {})
    this.descriptor = {
      capabilities: resumableTerminalCliCapabilities,
      displayName,
      documentationUrl,
      icon: catalogProviderIcons[id],
      id,
      launch
    }
  }
}
