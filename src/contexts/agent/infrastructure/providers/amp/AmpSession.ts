import { createAgentError } from '../../../application/errors/AgentErrors'
import { runAgentProviderCliCommand } from '../shared/NodeAgentProviderCliDetector'
import {
  hasSessionFlag,
  type DeclarativeTerminalCliSession
} from '../terminal-cli/DeclarativeTerminalCliSession'
import { uuidSession } from '../terminal-cli/UuidTerminalCliSession'

// Amp chooses the model and executor when allocating the empty thread.
// Keep interaction-only options (including labels and MCP config) on continue.
const creationValueOptions = new Set([
  '--settings-file',
  '-m',
  '--mode',
  '--effort',
  '--features',
  '--executor',
  '--runner-dir',
  '--model'
])

const valueOptions = new Set([
  ...creationValueOptions,
  '--log-level',
  '--log-file',
  '--mcp-config',
  '--attach',
  '--profile',
  '--title',
  '-l',
  '--label',
  '--space'
])

function creationArgs(args: readonly string[]): string[] {
  const options: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    const name = arg.split('=', 1)[0]!
    if (arg === '--fast') options.push(arg)
    if (!valueOptions.has(name)) continue
    const value = name === arg ? args[++i] : arg.slice(name.length + 1)
    if (!creationValueOptions.has(name)) continue
    if (!value || (name === arg && value.startsWith('-'))) {
      throw createAgentError('AGENT_PROVIDER_ARGUMENTS_INVALID', 'Missing Amp option value.')
    }
    options.push(arg)
    if (name === arg) options.push(value)
  }
  return options
}

// Only the thread ID is consumed. The CLI can also point at a loopback AMP_URL.
const threadUrl =
  /^(?:https:\/\/[\w.-]+|http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d+)?\/threads\/(T-[0-9a-f-]+)\/?$/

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
        const options = creationArgs(profile.arguments)
        try {
          const { stdout } = await runAgentProviderCliCommand(
            profile.executable,
            [...options, 'threads', 'new', '--visibility', 'private'],
            { environment: profile.environment, cwd: workspaceDirectory, timeoutMs: 10_000 }
          )
          const value = threadUrl.exec(stdout.trim())?.[1]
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
