import type {
  AgentFreshSessionStrategy,
  AgentProviderSessionRefCodec,
  AgentResumeStrategy
} from '../../../application/ports/AgentProviderContribution'

export interface DeclarativeTerminalCliSession {
  readonly freshSession: AgentFreshSessionStrategy
  readonly resume: AgentResumeStrategy
  readonly sessionRefCodec: AgentProviderSessionRefCodec
}
