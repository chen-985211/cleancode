import { resolveTerminalFile } from '../services/resolveTerminalFile'
import { createRunError } from '../errors/RunErrors'

import type { OpenTerminalLinkCommand, TerminalLinkOpenResult } from '../dto/TerminalLink'
import type {
  TerminalLinkContextPort,
  TerminalLinkFileSystemPort,
  TerminalLinkOpenerPort
} from '../ports/TerminalLinkPorts'

export class OpenTerminalLinkUseCase {
  constructor(
    private readonly contexts: TerminalLinkContextPort,
    private readonly files: TerminalLinkFileSystemPort,
    private readonly opener: TerminalLinkOpenerPort
  ) {}

  async execute(command: OpenTerminalLinkCommand): Promise<TerminalLinkOpenResult> {
    const target = command.rawTarget.trim()
    const externalAddress = readExternalAddress(target)
    if (externalAddress) {
      try {
        await this.opener.openExternal(externalAddress)
      } catch {
        throw createRunError('TERMINAL_LINK_NOT_OPENABLE', 'The terminal link could not be opened.')
      }
      return { kind: 'external', target: externalAddress }
    }

    const { localTarget, resolved } = await resolveTerminalFile(command, this.contexts, this.files)
    const openCommand = {
      path: resolved.canonicalPath,
      ...(resolved.kind === 'file' && localTarget.line ? { line: localTarget.line } : {}),
      ...(resolved.kind === 'file' && localTarget.column ? { column: localTarget.column } : {})
    }
    try {
      await this.opener.openLocal(openCommand)
    } catch {
      throw createRunError(
        'TERMINAL_LINK_NOT_OPENABLE',
        'The local terminal link could not be opened.'
      )
    }

    return { kind: 'local', target: resolved.canonicalPath, ...localTarget.position }
  }
}

function readExternalAddress(target: string): string | null {
  try {
    const address = new URL(target)
    return address.protocol === 'http:' || address.protocol === 'https:' ? address.toString() : null
  } catch {
    return null
  }
}
