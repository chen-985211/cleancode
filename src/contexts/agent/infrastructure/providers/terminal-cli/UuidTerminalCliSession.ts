import { randomUUID } from 'node:crypto'

import { createAgentError } from '../../../application/errors/AgentErrors'
import type { AgentProviderSessionRefCodec } from '../../../application/ports/AgentProviderContribution'
import { ProviderSessionRef } from '../../../domain/value-objects/ProviderSessionRef'
import { hasSessionFlag, type DeclarativeTerminalCliSession } from './DeclarativeTerminalCliSession'

export const sessionUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function uuidSession(
  providerId: string,
  resumeArgs: readonly string[],
  prefix = ''
): DeclarativeTerminalCliSession {
  const sessionRefCodec: AgentProviderSessionRefCodec = {
    parse(input) {
      if (
        input.kind !== providerId + '-session' ||
        input.formatVersion !== 1 ||
        typeof input.value !== 'string' ||
        !input.value.startsWith(prefix) ||
        !sessionUuid.test(input.value.slice(prefix.length))
      ) {
        throw createAgentError(
          'AGENT_SESSION_INVALID',
          'Invalid Provider conversation identifier.',
          { providerId }
        )
      }
      return ProviderSessionRef.create(input).toSnapshot()
    }
  }
  return {
    sessionRefCodec,
    resume: {
      createResumeArgs: (ref) => [...resumeArgs, sessionRefCodec.parse(ref).value]
    }
  }
}

/** Only CLIs with a documented caller-assigned ID can bind at foreground start. */
export function assignedSession(
  providerId: string,
  {
    create,
    resume = create,
    prefix = '',
    conflicts = []
  }: {
    create: string
    resume?: string
    prefix?: string
    conflicts?: readonly string[]
  }
): DeclarativeTerminalCliSession {
  const session = uuidSession(providerId, [resume], prefix)
  return {
    ...session,
    conflictsWithSession: (args) => hasSessionFlag(args, [create, resume, ...conflicts]),
    freshSession: {
      createFreshSession() {
        const value = prefix + randomUUID()
        return {
          args: [create, value],
          sessionRef: session.sessionRefCodec.parse({
            kind: providerId + '-session',
            formatVersion: 1,
            value
          })
        }
      }
    }
  }
}
