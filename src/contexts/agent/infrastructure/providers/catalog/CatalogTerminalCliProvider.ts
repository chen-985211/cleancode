import type {
  AgentProviderDescriptor,
  AgentProviderLaunchConfiguration,
  AgentProviderPermissionConfiguration
} from '../../../application/ports/AgentProviderContribution'
import {
  baselineTerminalCliCapabilities,
  TerminalCliAgentProviderContribution
} from '../terminal-cli/TerminalCliContribution'
import { catalogProviderIcons } from './CatalogProviderIcons'

interface CatalogTerminalCliProviderConfig {
  readonly displayName: string
  readonly documentationUrl: string
  readonly executable?: string
  readonly id: keyof typeof catalogProviderIcons
  readonly permission?: AgentProviderPermissionConfiguration
}

export class CatalogTerminalCliProvider extends TerminalCliAgentProviderContribution {
  readonly descriptor: AgentProviderDescriptor

  constructor({
    id,
    displayName,
    documentationUrl,
    executable = id,
    permission
  }: CatalogTerminalCliProviderConfig) {
    const launch: AgentProviderLaunchConfiguration = {
      defaultArguments: [],
      defaultEnvironment: {},
      executable,
      ...(permission ? { permission } : {})
    }
    super({ launch, providerId: id }, {})
    this.descriptor = {
      capabilities: baselineTerminalCliCapabilities,
      displayName,
      documentationUrl,
      icon: catalogProviderIcons[id],
      id,
      launch
    }
  }
}
