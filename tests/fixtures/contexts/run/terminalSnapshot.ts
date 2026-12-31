import type { TerminalSnapshot } from '../../../../src/contexts/run/application/dto/TerminalModelSnapshot'

export function createTerminalSnapshot(): TerminalSnapshot {
  return {
    content: '',
    dimensions: { columns: 80, rows: 24 },
    identity: {
      blockId: 'terminal-1',
      generation: 1,
      gitBranch: 'main',
      projectDirectory: '/tmp/project',
      projectId: 'project-1',
      runId: 'run-1',
      sessionId: 'session-1',
      workspaceDirectory: '/tmp/project',
      workspaceId: 'main'
    },
    modes: {
      applicationCursorKeysMode: false,
      applicationKeypadMode: false,
      bracketedPasteMode: false,
      insertMode: false,
      mouseTrackingMode: 'none',
      originMode: false,
      reverseWraparoundMode: false,
      sendFocusMode: false,
      synchronizedOutputMode: false,
      wraparoundMode: true
    },
    restoreMarker: { sequence: 0, viewId: 'view-1' },
    scrollbackRows: 1000,
    sequence: 0,
    terminalSourceTheme: 'dark',
    title: '',
    transcript: '',
    unicodeVersion: '11',
    workingDirectory: '/tmp/project'
  }
}
