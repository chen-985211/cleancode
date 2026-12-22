import { createRunError } from '../errors/RunErrors'
import type { OpenTerminalLinkCommand } from '../dto/TerminalLink'
import type {
  TerminalLinkContextPort,
  TerminalLinkFileSystemPort
} from '../ports/TerminalLinkPorts'

export async function resolveTerminalFile(
  command: OpenTerminalLinkCommand,
  contexts: TerminalLinkContextPort,
  files: TerminalLinkFileSystemPort
) {
  const target = command.rawTarget.trim()
  if (hasUriScheme(target) || /^[\\/]{2}/u.test(target))
    throw createRunError('TERMINAL_LINK_NOT_ALLOWED', 'Expected a local path.')
  const localTarget = readLocalTarget(target)
  if (!localTarget) {
    throw createRunError(
      'TERMINAL_LINK_NOT_ALLOWED',
      'The terminal link is not an allowed local path.'
    )
  }

  const context = await contexts.getTerminalLinkContext(command)
  let resolved
  try {
    resolved = await files.resolve({
      ...context,
      rawPath: localTarget.path
    })
  } catch {
    throw createRunError('TERMINAL_LINK_NOT_FOUND', 'The local terminal link no longer exists.')
  }

  if (resolved.relativeSegments[0] === '..' || resolved.kind === 'other') {
    throw createRunError(
      'TERMINAL_LINK_NOT_ALLOWED',
      'The local terminal link is outside the current workspace.'
    )
  }

  return { localTarget, resolved }
}

function hasUriScheme(target: string): boolean {
  if (/^[\w.-]+\.\w+:\d+(?::\d+)?$/u.test(target)) return false
  return !/^[a-z]:[\\/]/iu.test(target) && /^[a-z][a-z\d+.-]*:/iu.test(target)
}

function readLocalTarget(target: string): {
  readonly path: string
  readonly line?: number
  readonly column?: number
  readonly position: {
    readonly line?: number
    readonly column?: number
  }
} | null {
  if (containsControlCharacter(target)) return null
  const withoutQuotes = target.replace(/^["'`](.*)["'`]$/u, '$1')
  const withLineAndColumn = /^(.*):(\d+):(\d+)$/u.exec(withoutQuotes)
  const withLine = withLineAndColumn ? null : /^(.*):(\d+)$/u.exec(withoutQuotes)
  const path = (withLineAndColumn?.[1] ?? withLine?.[1] ?? withoutQuotes).trim()
  if (!isRecognizableLocalPath(path)) return null

  const line = readPositiveInteger(withLineAndColumn?.[2] ?? withLine?.[2])
  const column = readPositiveInteger(withLineAndColumn?.[3])
  if ((withLineAndColumn || withLine) && !line) return null
  if (withLineAndColumn && !column) return null
  const position = { ...(line ? { line } : {}), ...(column ? { column } : {}) }
  return { path, ...position, position }
}

function containsControlCharacter(target: string): boolean {
  return [...target].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0
    return codePoint <= 31 || codePoint === 127
  })
}

function isRecognizableLocalPath(path: string): boolean {
  return (
    /^[^:\\/]+\.[a-z0-9]+$/iu.test(path) ||
    path.startsWith('/') ||
    path.startsWith('./') ||
    path.startsWith('../') ||
    path.includes('/') ||
    path.includes('\\')
  )
}

function readPositiveInteger(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined
}
