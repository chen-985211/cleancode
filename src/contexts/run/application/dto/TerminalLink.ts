import type { TerminalOwnerRef } from '../../domain/value-objects/TerminalRunScope'

export interface TerminalLinkIdentity {
  readonly projectId: string
  readonly workspaceId: string
  readonly blockId: string
  readonly sessionId: string
  readonly runId: string
  readonly generation: number
  readonly viewId: string
  readonly owner?: TerminalOwnerRef
}

export interface OpenTerminalLinkCommand extends TerminalLinkIdentity {
  readonly rawTarget: string
}

export type TerminalLinkOpenResult =
  | { readonly kind: 'external'; readonly target: string }
  | {
      readonly kind: 'local'
      readonly target: string
      readonly line?: number
      readonly column?: number
    }

export interface PreviewTerminalFileCommand extends OpenTerminalLinkCommand {
  readonly kind: 'image' | 'code'
}

export type TerminalFilePreview =
  | { readonly kind: 'image'; readonly mime: string; readonly bytes: Uint8Array }
  | {
      readonly kind: 'code'
      readonly text: string
      readonly language: string
      readonly firstLine: number
      readonly line?: number
    }
