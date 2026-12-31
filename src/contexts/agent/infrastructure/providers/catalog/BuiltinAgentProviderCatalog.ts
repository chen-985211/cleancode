import type { AgentProviderContribution } from '../../../application/ports/AgentProviderContribution'
import { createAmpSession } from '../amp/AmpSession'
import { createAntigravitySession } from '../antigravity/AntigravitySession'
import { ClaudeCodeAgentProviderContribution } from '../claude-code/ClaudeCodeAgentProviderContribution'
import { CodexAgentProviderContribution } from '../codex/CodexAgentProviderContribution'
import { HermesAgentProviderContribution } from '../hermes/HermesAgentProviderContribution'
import { OpenClawAgentProviderContribution } from '../openclaw/OpenClawAgentProviderContribution'
import { OpenCodeAgentProviderContribution } from '../opencode/OpenCodeAgentProviderContribution'
import { PiAgentProviderContribution } from '../pi/PiAgentProviderContribution'
import { assignedSession } from '../terminal-cli/UuidTerminalCliSession'
import { CatalogTerminalCliProvider } from './CatalogTerminalCliProvider'

export const builtinAgentProviderIds = [
  'claude-code',
  'codex',
  'opencode',
  'pi',
  'hermes',
  'openclaw',
  'copilot',
  'antigravity',
  'grok',
  'amp',
  'omp'
] as const

export function createBuiltinAgentProviderContributions(): readonly AgentProviderContribution[] {
  const contributions: Record<(typeof builtinAgentProviderIds)[number], AgentProviderContribution> =
    {
      'claude-code': new ClaudeCodeAgentProviderContribution(),
      codex: new CodexAgentProviderContribution(),
      opencode: new OpenCodeAgentProviderContribution(),
      pi: new PiAgentProviderContribution(),
      hermes: new HermesAgentProviderContribution(),
      openclaw: new OpenClawAgentProviderContribution(),
      copilot: new CatalogTerminalCliProvider({
        id: 'copilot',
        displayName: 'GitHub Copilot',
        session: assignedSession('copilot', {
          create: '--session-id',
          conflicts: ['--continue', '--resume', '-r', '--connect']
        }),
        documentationUrl: 'https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli',
        permission: { arguments: ['--yolo'] }
      }),
      antigravity: new CatalogTerminalCliProvider({
        id: 'antigravity',
        displayName: 'Antigravity',
        ...createAntigravitySession(),
        executable: 'agy',
        documentationUrl: 'https://antigravity.google/docs/cli-overview',
        permission: { arguments: ['--dangerously-skip-permissions'] }
      }),
      grok: new CatalogTerminalCliProvider({
        id: 'grok',
        displayName: 'Grok Build',
        session: assignedSession('grok', {
          create: '--session-id',
          resume: '--resume',
          conflicts: ['-s', '-r', '-c', '--continue', '--fork', '--fork-session', '--restore-code']
        }),
        documentationUrl: 'https://grok.com/product/build',
        permission: { arguments: ['--permission-mode', 'bypassPermissions'] }
      }),
      amp: new CatalogTerminalCliProvider({
        id: 'amp',
        displayName: 'Amp',
        session: createAmpSession(),
        documentationUrl: 'https://ampcode.com/manual#install'
      }),
      omp: new CatalogTerminalCliProvider({
        id: 'omp',
        displayName: 'OMP',
        session: assignedSession('omp', {
          create: '--session-id',
          conflicts: [
            '--session',
            '--no-session',
            '--from-claude',
            '--from-codex',
            '--from-agy',
            '-r',
            '--resume',
            '-c',
            '--continue',
            '--fork',
            '--restore'
          ]
        }),
        documentationUrl: 'https://omp.sh'
      })
    }
  return builtinAgentProviderIds.map((id) => contributions[id])
}
