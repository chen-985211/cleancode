import { createAgentError } from '../../../application/errors/AgentErrors'
import { runAgentProviderCliCommand } from '../shared/NodeAgentProviderCliDetector'
import {
  hasSessionFlag,
  type DeclarativeTerminalCliSession
} from '../terminal-cli/DeclarativeTerminalCliSession'
import { uuidSession } from '../terminal-cli/UuidTerminalCliSession'

const valueOptions = new Set([
  '--settings-file',
  '--log-level',
  '--log-file',
  '--mcp-config',
  '-m',
  '--mode',
  '--effort',
  '--features',
  '--executor',
  '--runner-dir',
  '--model',
  '--attach',
  '--profile',
  '--title',
  '-l',
  '--label',
  '--space'
])

function conflictsWithSession(args: readonly string[]) {
  if (
    hasSessionFlag(args, [
      '--last',
      '--pick',
      '--execute',
      '-x',
      '--orb-execute',
      '-ox',
      '--visibility'
    ])
  )
    return true
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (valueOptions.has(arg)) i++
    else if (arg === 'threads' || arg === 'thread' || arg === 't') return true
  }
  return false
}

export function createAmpSession(): DeclarativeTerminalCliSession {
  const session = uuidSession('amp', ['threads', 'continue'], 'T-')
  return {
    ...session,
    conflictsWithSession,
    freshSession: {
      async createFreshSession(profile, workspaceDirectory) {
        // The CLI allocates a private empty thread. Never infer ownership from
        // the latest thread in this checkout, even on a failed allocation.
        const options: string[] = []
        for (let i = 0; i < profile.arguments.length; i++) {
          const arg = profile.arguments[i]!
          if (arg === '--settings-file') {
            const value = profile.arguments[++i]
            if (!value)
              throw createAgentError(
                'AGENT_PROVIDER_ARGUMENTS_INVALID',
                'Missing Amp option value.'
              )
            options.push(arg, value)
          } else if (arg.startsWith('--settings-file=')) options.push(arg)
        }
        try {
          const { stdout } = await runAgentProviderCliCommand(
            profile.executable,
            [...options, 'threads', 'new', '--visibility', 'private'],
            { environment: profile.environment, cwd: workspaceDirectory, timeoutMs: 10_000 }
          )
          const value = /^https:\/\/[\w.-]+(?::\d+)?\/threads\/(T-[0-9a-f-]+)\/?$/.exec(
            stdout.trim()
          )?.[1]
          if (value) {
            const sessionRef = session.sessionRefCodec.parse({
              kind: 'amp-session',
              formatVersion: 1,
              value
            })
            return { args: session.resume.createResumeArgs(sessionRef), sessionRef }
          }
        } catch {
          // CLI errors can contain credentials, launch arguments or account details.
        }
        throw createAgentError(
          'AGENT_PROVIDER_UNAVAILABLE',
          'Amp did not return a new private thread.',
          { providerId: 'amp' }
        )
      }
    }
  }
}
