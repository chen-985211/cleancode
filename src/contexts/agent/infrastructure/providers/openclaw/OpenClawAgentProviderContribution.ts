import { openClawProviderIcon } from '../shared/AgentProviderBrandIcons'
import {
  resumableTerminalCliCapabilities,
  TerminalCliAgentProviderContribution,
  type TerminalCliAgentProviderOptions
} from '../terminal-cli/TerminalCliContribution'
import { assignedSession } from '../terminal-cli/UuidTerminalCliSession'

const openClawLaunch = {
  defaultArguments: ['tui'],
  defaultEnvironment: {},
  executable: 'openclaw'
} as const

export class OpenClawAgentProviderContribution extends TerminalCliAgentProviderContribution {
  readonly descriptor = {
    capabilities: resumableTerminalCliCapabilities,
    displayName: 'OpenClaw',
    documentationUrl: 'https://github.com/openclaw/openclaw',
    icon: openClawProviderIcon,
    id: 'openclaw',
    launch: openClawLaunch
  } as const

  constructor(options: TerminalCliAgentProviderOptions = {}) {
    super(
      {
        launch: openClawLaunch,
        providerId: 'openclaw',
        session: assignedSession('openclaw', { create: '--session', prefix: 'cleancode-' })
      },
      options
    )
  }
}
