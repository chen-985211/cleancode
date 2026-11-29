import type { AgentProviderDescriptor } from '../../../contexts/agent/application/ports/AgentProviderContribution'
import {
  assertTerminalDraft,
  pasteTerminalDraft,
  quoteTerminalFilePaths
} from '../../../contexts/run/presentation/terminal-surface/terminalPaste'
import type { TerminalSurface } from '../../../contexts/run/presentation/terminal-surface/terminalSurfaceRegistry'

export interface AgentPromptDraft {
  readonly text: string
  readonly imagePaths: readonly string[]
  readonly imageReferenceHeading: string
}

type PasteSurface = Pick<
  TerminalSurface,
  'getTextBeforeCursor' | 'isBracketedPasteMode' | 'onOutputSettled'
>
interface PasteOptions {
  readonly imagePasteLabel?: AgentProviderDescriptor['capabilities']['imagePasteLabel']
  readonly surface: PasteSurface
  readonly signal: AbortSignal
  readonly submit: boolean
  readonly write: (input: string) => Promise<void>
}

export async function pasteAgentPrompt(
  { text, imagePaths, imageReferenceHeading }: AgentPromptDraft,
  options: PasteOptions
) {
  const { surface, signal, write } = options
  const bracketed = surface.isBracketedPasteMode()
  const canAttachImages =
    imagePaths.length > 0 && bracketed && !!options.imagePasteLabel && !!surface.getTextBeforeCursor
  const separator = canAttachImages ? '\n' : ''
  assertTerminalDraft(separator + text)
  signal.throwIfAborted()

  const firstReference = canAttachImages ? await pasteNativeImages(imagePaths, options) : 0
  const lines = text ? [text] : []
  if (firstReference < imagePaths.length)
    lines.push(imageReferenceHeading, ...imagePaths.slice(firstReference))
  signal.throwIfAborted()
  if (lines.length) await pasteTerminalDraft(separator + lines.join('\n'), bracketed, write)
  if (options.submit) {
    signal.throwIfAborted()
    await write('\r')
  }
}

async function pasteNativeImages(
  paths: readonly string[],
  { surface, signal, write, imagePasteLabel }: PasteOptions
) {
  const readPrefix = (length?: number) => surface.getTextBeforeCursor?.(length).trimEnd() ?? ''
  const readLabel = (prefix: string) => {
    const match = /\[Image (#?)[1-9]\d*\]$/u.exec(prefix)
    return match && imagePasteLabel === `[Image ${match[1]}n]` ? match[0] : null
  }
  for (const [index, path] of paths.entries()) {
    signal.throwIfAborted()
    // Windows paths cannot contain a double quote. Preserve literal backslashes and apostrophes.
    const quoted = /^(?:[a-z]:\\|\\\\)/iu.test(path)
      ? '"' + path + '"'
      : quoteTerminalFilePaths([path])
    const tailLength = quoted.length + 128
    const before = readPrefix(tailLength)
    const previousLabel = readLabel(before)
    await pasteTerminalDraft(quoted, true, write)
    const attached = await waitForAttachment(surface, signal, () => {
      const label = readLabel(readPrefix())
      return label !== null && label !== previousLabel
    })
    if (!attached) {
      // Some CLIs leave the file paste in the editable draft as plain text.
      const after = readPrefix(tailLength)
      const literal = after === path || after.endsWith(' ' + path)
      const literalInQuotes = quoted.includes(path) && after.endsWith(quoted)
      const echoed = before !== after && (literal || literalInQuotes)
      return echoed ? index + 1 : index
    }
  }
  return paths.length
}

function waitForAttachment(surface: PasteSurface, signal: AbortSignal, ready: () => boolean) {
  signal.throwIfAborted()
  if (ready()) return true
  return new Promise<boolean>((resolve, reject) => {
    const stop = surface.onOutputSettled(check)
    const deadline = window.setTimeout(() => finish(ready()), 8000)
    signal.addEventListener('abort', abort, { once: true })
    function abort() {
      finish(false)
    }
    function check() {
      if (ready()) finish(true)
    }
    function finish(attached: boolean) {
      stop()
      window.clearTimeout(deadline)
      signal.removeEventListener('abort', abort)
      if (signal.aborted) reject(signal.reason)
      else resolve(attached)
    }
    check()
  })
}
