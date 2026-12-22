import { constants } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'

import type {
  ResolveTerminalLinkPathCommand,
  ResolvedTerminalLinkPath,
  TerminalPreviewFilePort
} from '../../application/ports/TerminalLinkPorts'

export class NodeTerminalLinkFileSystemAdapter implements TerminalPreviewFilePort {
  async resolve(command: ResolveTerminalLinkPathCommand): Promise<ResolvedTerminalLinkPath> {
    const [canonicalWorkspace, canonicalPath] = await Promise.all([
      realpath(command.workspaceDirectory),
      realpath(
        isAbsolute(command.rawPath)
          ? command.rawPath
          : resolve(command.workingDirectory, command.rawPath)
      )
    ])
    const targetStat = await stat(canonicalPath)
    const relativePath = relative(canonicalWorkspace, canonicalPath)

    return {
      canonicalPath,
      kind: targetStat.isFile() ? 'file' : targetStat.isDirectory() ? 'directory' : 'other',
      relativeSegments: isAbsolute(relativePath)
        ? ['..']
        : relativePath
          ? relativePath.split(sep)
          : []
    }
  }

  async read(canonicalPath: string, maximumBytes: number): Promise<Uint8Array | null> {
    const handle = await open(
      canonicalPath,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
    )
    try {
      const metadata = await handle.stat()
      if (!metadata.isFile() || !metadata.size || metadata.size > maximumBytes) return null
      // Recheck the opened file after resolution, including replaced parent directories.
      if ((await realpath(canonicalPath)) !== canonicalPath) return null
      const current = await stat(canonicalPath)
      if (current.dev !== metadata.dev || current.ino !== metadata.ino) return null
      const bytes = new Uint8Array(metadata.size)
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) return null
        offset += bytesRead
      }
      return bytes
    } finally {
      await handle.close()
    }
  }
}
