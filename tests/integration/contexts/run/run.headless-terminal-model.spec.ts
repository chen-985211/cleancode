import { HeadlessTerminalModelAdapter } from '../../../../src/contexts/run/infrastructure/terminal-model/HeadlessTerminalModelAdapter'

describe('headless terminal model', () => {
  it('publishes only valid changed OSC 7 working directories for the current run', async () => {
    const workingDirectoryChanges: string[] = []
    const adapter = new HeadlessTerminalModelAdapter()
    const identity = createIdentity()

    adapter.create({
      identity,
      columns: 80,
      rows: 24,
      workingDirectory: '/work/app',
      onQueryResponse: () => undefined,
      onFlowControlChange: () => undefined,
      onWorkingDirectoryChanged: (workingDirectory) =>
        workingDirectoryChanges.push(workingDirectory)
    })

    adapter.updateWorkingDirectory(identity, '/work/app/query-fallback')

    expect(workingDirectoryChanges).toEqual([])
    expect(adapter.readWorkingDirectory(identity)).toBe('/work/app/query-fallback')

    adapter.acceptOutput(identity, '\u001b]7;file://localhost/work/app/query-fallback\u0007')
    adapter.acceptOutput(identity, '\u001b]7;file://localhost/work/app/query-fallback\u0007')
    adapter.acceptOutput(identity, '\u001b]7;file://localhost/work/app/src\u0007')
    adapter.acceptOutput(identity, '\u001b]7;file://localhost/work/app/src\u001b\\')
    adapter.acceptOutput(identity, '\u001b]7;https://localhost/ignored\u0007')
    adapter.acceptOutput(identity, '\u001b]7;file://localhost/work/app/%E4%B8%AD%E6%96%87\u0007')
    await adapter.flush(identity)

    expect(workingDirectoryChanges).toEqual([
      '/work/app/query-fallback',
      '/work/app/src',
      '/work/app/中文'
    ])
    expect(adapter.readWorkingDirectory(identity)).toBe('/work/app/中文')
  })

  it('restores screen state, alternate buffer, modes and monotonic output sequence', async () => {
    const queryResponses: string[] = []
    const flowControl: boolean[] = []
    const titleChanges: string[] = []
    const adapter = new HeadlessTerminalModelAdapter()
    const identity = createIdentity()

    adapter.create({
      identity,
      columns: 40,
      rows: 8,
      workingDirectory: '/work/app',
      onQueryResponse: (response) => queryResponses.push(response),
      onFlowControlChange: (isPaused) => flowControl.push(isPaused),
      onTitleChanged: (title) => titleChanges.push(title)
    })

    expect(
      adapter.acceptOutput(
        identity,
        '\u001b]2;Build Logs\u0007\u001b]7;file://localhost/work/app/src\u0007\u001b[31mnormal\u001b[0m\r\n'
      ).sequence
    ).toBe(1)
    expect(
      adapter.acceptOutput(identity, '\u001b[?2004h\u001b[?1049h\u001b[32malternate').sequence
    ).toBe(2)

    const visibleOutput: Array<{ readonly sequence: number; readonly data: string }> = []
    const snapshot = await adapter.attachView({
      identity,
      viewId: 'view-1',
      onOutput: (event) => visibleOutput.push(event.output)
    })

    expect(snapshot.sequence).toBe(2)
    expect(snapshot.unicodeVersion).toBe('11')
    expect(snapshot.restoreMarker).toEqual({ viewId: 'view-1', sequence: 2 })
    expect(snapshot.content).toContain('normal')
    expect(snapshot.content).toContain('\u001b[?1049h')
    expect(snapshot.content).toContain('alternate')
    expect(snapshot.transcript).toContain('normal')
    expect(snapshot.transcript).not.toContain('alternate')
    expect(snapshot.modes.bracketedPasteMode).toBe(true)
    expect(snapshot.dimensions).toEqual({ columns: 40, rows: 8 })
    expect(snapshot.title).toBe('Build Logs')
    expect(titleChanges).toEqual(['Build Logs'])
    expect(snapshot.workingDirectory).toBe('/work/app/src')

    adapter.acceptOutput(identity, '\r\nlive')

    expect(visibleOutput).toEqual([
      {
        sequence: 3,
        data: '\r\nlive'
      }
    ])
    expect(flowControl).toEqual([true, false])
    expect(queryResponses).toEqual([])
  })

  it('replays only active OSC assignments ahead of an unfinished parser sequence', async () => {
    const adapter = new HeadlessTerminalModelAdapter()
    const identity = createIdentity()
    const replies: string[] = []
    const callbacks = {
      onQueryResponse: (data: string) => replies.push(data),
      onFlowControlChange: () => {}
    }
    try {
      adapter.create({
        identity,
        columns: 40,
        rows: 8,
        workingDirectory: '/work/app',
        ...callbacks
      })
      adapter.acceptOutput(identity, '\x1b]4;7;#abc;8;#123456;15;rg')
      adapter.acceptOutput(identity, 'b:aa/bb/cc\x07\x1b]104;8\x07\x1b]4;7;bogus;256;#111\x07')
      adapter.acceptOutput(identity, '\x1b]10;#123;#456;#789\x07\x1b]110;\x07\x1b]11;?\x07')
      adapter.acceptOutput(identity, '\x1b]4;9;rgb:11/')
      const checkpoint = await adapter.captureCheckpoint(identity)
      for (const data of [checkpoint.content, checkpoint.normalContent]) {
        expect(data).toContain('#abc')
        expect(data).toContain('rgb:aa/bb/cc')
        expect(data).toContain('#456')
        expect(data).toContain('#789')
        expect(data).not.toMatch(/#123|bogus|#111|;\?/)
      }
      expect(checkpoint.content).toMatch(/rgb:11\/$/)
      expect(checkpoint.normalContent).not.toContain('rgb:11/')
      await adapter.restoreCheckpoint({ checkpoint, ...callbacks })
      adapter.acceptOutput(identity, '22/33\x07')
      const complete = await adapter.captureCheckpoint(identity)
      expect(complete.content).toContain('rgb:11/22/33')
      adapter.acceptOutput(identity, '\x1b]104;\x07\x1b]111;\x07\x1b]112;\x07')
      const cleared = await adapter.captureCheckpoint(identity)
      expect(cleared.content).not.toMatch(/#abc|rgb:aa|rgb:11|#456|#789/)
      expect(replies).toHaveLength(1)
    } finally {
      adapter.disposeAll()
    }
  })

  it('hands terminal query authority between the hidden model and the attached view', async () => {
    const queryResponses: string[] = []
    const adapter = new HeadlessTerminalModelAdapter()
    const identity = createIdentity()

    adapter.create({
      identity,
      columns: 80,
      rows: 24,
      workingDirectory: '/work/app',
      onQueryResponse: (response) => queryResponses.push(response),
      onFlowControlChange: () => undefined
    })
    adapter.acceptOutput(identity, '\u001b[6n')
    await adapter.flush(identity)

    expect(queryResponses).toEqual(['\u001b[1;1R'])

    await adapter.attachView({
      identity,
      viewId: 'view-1',
      onOutput: () => undefined
    })
    adapter.acceptOutput(identity, '\u001b[6n')
    await adapter.flush(identity)

    expect(queryResponses).toEqual(['\u001b[1;1R'])

    await adapter.detachView(identity, 'view-1')
    adapter.acceptOutput(identity, '\u001b[6n')
    await adapter.flush(identity)

    expect(queryResponses).toEqual(['\u001b[1;1R', '\u001b[1;1R'])
  })

  it.each([
    {
      background: '\u001b]11;rgb:2020/2323/2626\u001b\\',
      foreground: '\u001b]10;rgb:d6d6/dede/e8e8\u001b\\',
      theme: 'dark' as const
    },
    {
      background: '\u001b]11;rgb:f2f2/f4f4/f5f5\u001b\\',
      foreground: '\u001b]10;rgb:1717/2020/3333\u001b\\',
      theme: 'light' as const
    }
  ])(
    'answers from the displayed $theme palette and respects OSC overrides across view ownership',
    async ({ background, foreground, theme }) => {
      const queryResponses: string[] = []
      const adapter = new HeadlessTerminalModelAdapter()
      const identity = createIdentity()
      adapter.create({
        identity,
        columns: 80,
        rows: 24,
        workingDirectory: '/work/app',
        terminalSourceTheme: theme,
        onQueryResponse: (response) => queryResponses.push(response),
        onFlowControlChange: () => undefined
      })

      adapter.acceptOutput(identity, '\u001b]10;?\u0007\u001b]11;?\u001b\\')
      await adapter.flush(identity)
      expect(queryResponses).toEqual([foreground, background])

      const snapshot = await adapter.attachView({
        identity,
        viewId: 'view-1',
        onOutput: () => undefined
      })
      adapter.acceptOutput(identity, '\u001b]10;#ffeedd\u0007\u001b]11;#123456\u0007')
      adapter.acceptOutput(identity, '\u001b]10;')
      adapter.acceptOutput(identity, '?\u001b\\\u001b]11;?\u0007')
      await adapter.flush(identity)

      expect(snapshot.terminalSourceTheme).toBe(theme)
      const explicitForeground = '\x1b]10;rgb:ffff/eeee/dddd\x1b\\'
      const explicitBackground = '\x1b]11;rgb:1212/3434/5656\x1b\\'
      expect(queryResponses).toEqual([
        foreground,
        background,
        explicitForeground,
        explicitBackground
      ])

      await adapter.detachView(identity, 'view-1')
      adapter.acceptOutput(identity, '\u001b]11;?\u001b\\')
      await adapter.flush(identity)

      expect(queryResponses.at(-1)).toBe(explicitBackground)
      adapter.acceptOutput(identity, '\x1b]110;\x07\x1b]111;\x07\x1b]10;?;?\x07')
      await adapter.flush(identity)
      expect(queryResponses.slice(-2)).toEqual([foreground, background])
      adapter.disposeAll()
    }
  )

  it('reports the current theme once to subscribed programs, including with an attached view', async () => {
    const adapter = new HeadlessTerminalModelAdapter()
    const identity = createIdentity()
    const replies: string[] = []
    adapter.create({
      identity,
      columns: 80,
      rows: 24,
      workingDirectory: '/work/app',
      terminalSourceTheme: 'dark',
      onQueryResponse: (reply) => replies.push(reply),
      onFlowControlChange: () => {}
    })
    try {
      const send = async (output: string) => {
        adapter.acceptOutput(identity, output)
        await adapter.flush(identity)
      }
      await send('\x1b[?996n\x1b[?2031$p')
      expect(replies.splice(0)).toEqual(['\x1b[?997;1n', '\x1b[?2031;2$y'])
      adapter.setDisplayTheme('light')
      expect(replies).toEqual([])
      await send('\x1b]11;?\x07\x1b[?2004;2031h')
      expect(replies.splice(0)).toEqual(['\x1b]11;rgb:f2f2/f4f4/f5f5\x1b\\'])
      const snapshot = await adapter.attachView({ identity, viewId: 'v', onOutput: () => {} })
      expect(snapshot.terminalSourceTheme).toBe('dark')
      expect(snapshot.modes.bracketedPasteMode).toBe(true)
      await send('\x1b[?2031$p\x1b[?996n')
      adapter.setDisplayTheme('dark')
      adapter.setDisplayTheme('dark')
      expect(replies.splice(0)).toEqual(['\x1b[?2031;1$y', '\x1b[?997;2n', '\x1b[?997;1n'])
      await adapter.detachView(identity, 'v')
      adapter.setDisplayTheme('light')
      await send('\x1b[?2031l')
      adapter.setDisplayTheme('dark')
      expect(replies.splice(0)).toEqual(['\x1b[?997;2n'])
      await send('\x1b[?2031h\x1bc')
      adapter.setDisplayTheme('light')
      expect(replies).toEqual([])
    } finally {
      adapter.disposeAll()
    }
  })

  it('rejects stale identities and releases every model idempotently', async () => {
    const adapter = new HeadlessTerminalModelAdapter()
    const identity = createIdentity()

    adapter.create({
      identity,
      columns: 80,
      rows: 24,
      workingDirectory: '/work/app',
      onQueryResponse: () => undefined,
      onFlowControlChange: () => undefined
    })

    expect(() =>
      adapter.acceptOutput({ ...identity, generation: identity.generation + 1 }, 'stale')
    ).toThrowError(expect.objectContaining({ code: 'TERMINAL_MODEL_IDENTITY_MISMATCH' }))

    adapter.retire(identity)
    adapter.retire(identity)

    expect(adapter.getDiagnostics()).toMatchObject({ modelCount: 0, attachedViewCount: 0 })
    await expect(
      adapter.attachView({ identity, viewId: 'missing-view', onOutput: () => undefined })
    ).rejects.toMatchObject({ code: 'TERMINAL_MODEL_NOT_FOUND' })
  })

  it('applies bounded model backpressure and resumes after parsing drains', async () => {
    const flowControl: boolean[] = []
    const adapter = new HeadlessTerminalModelAdapter()
    const identity = createIdentity()
    adapter.create({
      identity,
      columns: 80,
      rows: 24,
      workingDirectory: '/work/app',
      onQueryResponse: () => undefined,
      onFlowControlChange: (isPaused) => flowControl.push(isPaused)
    })

    adapter.acceptOutput(identity, 'x'.repeat(1024 * 1024))
    expect(flowControl).toEqual([true])

    await adapter.flush(identity)

    expect(flowControl).toEqual([true, false])
    expect(adapter.getDiagnostics().pendingOutputBytes).toBe(0)
  })

  it('applies one scrollback budget to current and future models', async () => {
    const adapter = new HeadlessTerminalModelAdapter()
    const firstIdentity = createIdentity()
    adapter.create({
      identity: firstIdentity,
      columns: 20,
      rows: 2,
      workingDirectory: '/work/app',
      onQueryResponse: () => undefined,
      onFlowControlChange: () => undefined
    })
    adapter.setScrollbackRows(5000)

    const firstSnapshot = await adapter.attachView({
      identity: firstIdentity,
      viewId: 'view-first',
      onOutput: () => undefined
    })
    const secondIdentity = { ...firstIdentity, sessionId: 'session-2', runId: 'run-2' }
    adapter.create({
      identity: secondIdentity,
      columns: 20,
      rows: 2,
      workingDirectory: '/work/app',
      onQueryResponse: () => undefined,
      onFlowControlChange: () => undefined
    })
    const secondSnapshot = await adapter.attachView({
      identity: secondIdentity,
      viewId: 'view-second',
      onOutput: () => undefined
    })

    expect(firstSnapshot.scrollbackRows).toBe(5000)
    expect(secondSnapshot.scrollbackRows).toBe(5000)
  })

  it('checkpoints and restores both buffers without losing sequence authority', async () => {
    const original = new HeadlessTerminalModelAdapter()
    const identity = createIdentity()
    original.create({
      identity,
      columns: 40,
      rows: 8,
      workingDirectory: '/work/app',
      onQueryResponse: () => undefined,
      onFlowControlChange: () => undefined
    })
    original.acceptOutput(identity, 'normal history\r\n')
    original.acceptOutput(identity, '\u001b[?2004h\u001b[?1049hfull-screen state')

    const checkpoint = await original.captureCheckpoint(identity)

    expect(checkpoint).toMatchObject({
      schemaVersion: 1,
      sequence: 2,
      transcript: expect.stringContaining('normal history'),
      dimensions: { columns: 40, rows: 8 },
      modes: { bracketedPasteMode: true }
    })
    expect(checkpoint.normalContent).toContain('normal history')
    expect(checkpoint.normalContent).not.toContain('full-screen state')
    expect(checkpoint.content).toContain('full-screen state')

    const restored = new HeadlessTerminalModelAdapter()
    await restored.restoreCheckpoint({
      checkpoint,
      onQueryResponse: () => undefined,
      onFlowControlChange: () => undefined
    })
    const snapshot = await restored.attachView({
      identity,
      viewId: 'restored-view',
      onOutput: () => undefined
    })

    expect(snapshot.sequence).toBe(2)
    expect(snapshot.content).toContain('normal history')
    expect(snapshot.content).toContain('full-screen state')
    expect(restored.acceptOutput(identity, '\r\nafter recovery').sequence).toBe(3)
  })
})

function createIdentity() {
  return {
    projectId: 'project-app',
    projectDirectory: '/work/app',
    workspaceId: 'main',
    workspaceDirectory: '/work/app',
    gitBranch: 'main',
    blockId: 'block-1',
    sessionId: 'session-1',
    runId: 'run-1',
    generation: 1
  }
}
