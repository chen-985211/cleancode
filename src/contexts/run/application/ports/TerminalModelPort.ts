import type {
  TerminalModelIdentity,
  TerminalModelCheckpoint,
  TerminalModelDiagnosticsSnapshot,
  TerminalSnapshot
} from '../dto/TerminalModelSnapshot'
import type { TerminalScrollbackRows } from '../dto/TerminalRuntimeSettings'
import type { TerminalSourceTheme } from '../../domain/aggregates/TerminalSession'

export interface SequencedTerminalOutput {
  readonly sequence: number
  readonly data: string
}

export interface TerminalViewOutputEvent {
  readonly viewId: string
  readonly scope: TerminalModelIdentity
  readonly sessionId: string
  readonly output: SequencedTerminalOutput
}

export interface CreateTerminalModelCommand {
  readonly identity: TerminalModelIdentity
  readonly columns: number
  readonly rows: number
  readonly workingDirectory: string
  readonly terminalSourceTheme?: TerminalSourceTheme
  readonly onQueryResponse: (response: string) => void
  readonly onFlowControlChange: (isPaused: boolean) => void
  readonly onTitleChanged?: (title: string) => void
  readonly onWorkingDirectoryChanged?: (workingDirectory: string) => void
}

export interface AttachTerminalViewCommand {
  readonly identity: TerminalModelIdentity
  readonly viewId: string
  readonly onOutput: (event: TerminalViewOutputEvent) => void
}

export interface RestoreTerminalModelCommand {
  readonly checkpoint: TerminalModelCheckpoint
  readonly terminalSourceTheme?: TerminalSourceTheme
  readonly onQueryResponse: (response: string) => void
  readonly onFlowControlChange: (isPaused: boolean) => void
  readonly onWorkingDirectoryChanged?: (workingDirectory: string) => void
}

export interface TerminalModelPort {
  create(command: CreateTerminalModelCommand): void
  acceptOutput(identity: TerminalModelIdentity, data: string): SequencedTerminalOutput
  attachView(command: AttachTerminalViewCommand): Promise<TerminalSnapshot>
  detachView(identity: TerminalModelIdentity, viewId: string): Promise<void>
  flush(identity: TerminalModelIdentity): Promise<void>
  readWorkingDirectory(identity: TerminalModelIdentity): string
  resize(identity: TerminalModelIdentity, columns: number, rows: number): void
  setScrollbackRows(rows: TerminalScrollbackRows): void
  setDisplayTheme(theme: TerminalSourceTheme): void
  updateWorkingDirectory(identity: TerminalModelIdentity, workingDirectory: string): void
  retire(identity: TerminalModelIdentity): void
  disposeAll(): void
  getDiagnostics(): TerminalModelDiagnosticsSnapshot
}

export interface TerminalModelRecoveryPort extends TerminalModelPort {
  captureCheckpoint(identity: TerminalModelIdentity): Promise<TerminalModelCheckpoint>
  restoreCheckpoint(command: RestoreTerminalModelCommand): Promise<void>
}
