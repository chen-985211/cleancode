import type {
  AgentFreshSessionStrategy,
  AgentProviderSessionRefCodec,
  AgentResumeStrategy
} from '../../../application/ports/AgentProviderContribution'

export interface DeclarativeTerminalCliSession {
  readonly freshSession?: AgentFreshSessionStrategy
  readonly conflictsWithSession?: (args: readonly string[]) => boolean
  readonly resume: AgentResumeStrategy
  readonly sessionRefCodec: AgentProviderSessionRefCodec
}

export function hasSessionFlag(args: readonly string[], flags: readonly string[]): boolean {
  return args.some(
    (arg) =>
      arg === '--' ||
      flags.some(
        (flag) =>
          arg === flag ||
          arg.startsWith(flag + '=') ||
          (/^-[a-z]$/.test(flag) && arg.startsWith(flag))
      )
  )
}
