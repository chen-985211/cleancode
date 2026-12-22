import type { PreviewTerminalFileCommand, TerminalFilePreview } from '../dto/TerminalLink'
import type { TerminalLinkContextPort, TerminalPreviewFilePort } from '../ports/TerminalLinkPorts'
import { resolveTerminalFile } from '../services/resolveTerminalFile'
import { terminalPreviewFormat } from '../services/terminalPreviewFormat'

export class PreviewTerminalFileUseCase {
  constructor(
    private readonly contexts: TerminalLinkContextPort,
    private readonly files: TerminalPreviewFilePort
  ) {}
  async execute(command: PreviewTerminalFileCommand): Promise<TerminalFilePreview | null> {
    // Text printed by a terminal is untrusted. Only a local file of the requested type is eligible.
    if (terminalPreviewFormat(command.rawTarget)?.kind !== command.kind) return null
    try {
      const { localTarget, resolved } = await resolveTerminalFile(
        command,
        this.contexts,
        this.files
      )
      const format = terminalPreviewFormat(resolved.canonicalPath)
      if (resolved.kind !== 'file' || format?.kind !== command.kind) return null
      const bytes = await this.files.read(
        resolved.canonicalPath,
        format.kind === 'image' ? 8 * 1024 * 1024 : 1024 * 1024
      )
      if (!bytes) return null
      if (format.kind === 'image') {
        return matchesSignature(bytes, format.mime)
          ? { kind: 'image', mime: format.mime, bytes }
          : null
      }
      if (bytes.includes(0)) return null
      const lines = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split(/\r?\n/u)
      const line = localTarget.line
      if (line && line > lines.length) return null
      const start = Math.max(0, (line ?? 1) - 5)
      const text = lines
        .slice(start, start + 9)
        .map((row) => row.slice(0, 360))
        .join('\n')
      return { kind: 'code', language: format.language, firstLine: start + 1, line, text }
    } catch {
      // A path candidate can be absent, outside the workspace, stale or unreadable.
      return null
    }
  }
}

function matchesSignature(bytes: Uint8Array, mime: string) {
  const prefix = String.fromCharCode(...bytes.subarray(0, 12))
  switch (mime) {
    case 'image/png':
      return prefix.startsWith('\x89PNG\r\n\x1a\n')
    case 'image/jpeg':
      return prefix.startsWith('\xff\xd8\xff')
    case 'image/gif':
      return prefix.startsWith('GIF87a') || prefix.startsWith('GIF89a')
    case 'image/webp':
      return prefix.startsWith('RIFF') && prefix.endsWith('WEBP')
    default:
      return false
  }
}
