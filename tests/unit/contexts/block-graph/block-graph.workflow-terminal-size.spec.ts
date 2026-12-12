import {
  BlockGraph,
  terminalBlockVisibleSize
} from '../../../../src/contexts/block-graph/domain/aggregates/BlockGraph'

describe('terminal expansion sizes', () => {
  it.each([
    { size: undefined, expected: { width: 420, height: 280 } },
    { size: { width: 720, height: 460 }, expected: { width: 420, height: 280 } },
    { size: { width: 560, height: 340 }, expected: { width: 420, height: 280 } },
    { size: { width: 720, height: 459 }, expected: { width: 720, height: 459 } },
    { size: { width: 640, height: 380 }, expected: { width: 640, height: 380 } }
  ])('normalizes only default sizes for each group entry path ($size)', ({ size, expected }) => {
    for (const entry of ['create', 'preserve', 'insert', 'move'] as const) {
      const graph = BlockGraph.createDefault({ projectId: 'p', workspaceId: 'w' })
      const input = { id: 't', name: 'Test', description: '', position: { x: 232, y: 376 }, size }
      const group = { id: 'g', name: 'Tools', position: { x: 200, y: 300 } }
      if (entry === 'insert' || entry === 'move') {
        graph.createTerminalGroup(group)
        graph.createTerminalBlock({
          ...input,
          terminalGroupId: entry === 'insert' ? 'g' : undefined
        })
        if (entry === 'move') graph.addTerminalToGroup('g', 't')
      } else {
        graph.createTerminalBlock(input)
        graph.createTerminalGroup(
          { ...group, memberBlockIds: ['t'] },
          entry === 'create' ? 'flow-rows' : 'preserve'
        )
      }
      expect(graph.blocks[0], entry).toMatchObject({ position: input.position, size: expected })
      expect(graph.terminalGroups[0].position).toEqual(group.position)
      expect(BlockGraph.fromSnapshot(graph.toSnapshot()).toSnapshot()).toEqual(graph.toSnapshot())
    }
  })

  it('restores default members without resizing ungrouped terminals or losing custom layouts', () => {
    const graph = BlockGraph.createDefault({ projectId: 'p', workspaceId: 'w' })
    for (const [i, id] of ['test', 'custom', 'folded', 'outside'].entries()) {
      graph.createTerminalBlock({
        id,
        name: id,
        description: '',
        position: { x: 100 + i * 800, y: 120 + 70 * i },
        isCollapsed: id === 'folded',
        size:
          id === 'custom'
            ? { width: 610, height: 410 }
            : id === 'folded'
              ? { width: 560, height: 340 }
              : undefined
      })
    }
    const before = graph.toSnapshot()
    const snapshot = BlockGraph.fromSnapshot({
      ...before,
      terminalGroups: [
        {
          id: 'g',
          type: 'terminal-group',
          name: 'Tools',
          position: { x: 68, y: 44 },
          size: { width: 1884, height: 600 },
          memberBlockIds: ['test', 'custom', 'folded'],
          isCollapsed: false
        }
      ]
    }).toSnapshot()
    expect(snapshot.blocks.map((block) => block.position)).toEqual(
      before.blocks.map((block) => block.position)
    )
    expect(snapshot.blocks.map((block) => block.size)).toEqual([
      { width: 420, height: 280 },
      { width: 610, height: 410 },
      { width: 420, height: 280 },
      { width: 720, height: 460 }
    ])
    expect(terminalBlockVisibleSize(snapshot.blocks[2])).toEqual({ width: 220, height: 44 })
    expect(snapshot.terminalGroups[0].position).toEqual({ x: 68, y: 44 })
    expect(BlockGraph.fromSnapshot(snapshot).toSnapshot()).toEqual(snapshot)
  })

  it.each([false, true])(
    'tightens an old default frame without moving its saved members, connected=%s',
    (connected) => {
      const graph = BlockGraph.createDefault({ projectId: 'p', workspaceId: 'w' })
      for (const [index, id] of ['a', 'b'].entries()) {
        graph.createTerminalBlock({
          id,
          name: id,
          description: '',
          position: { x: 100 + index * 784, y: 120 }
        })
      }
      if (connected) graph.connectTerminalBlocks({ sourceBlockId: 'a', targetBlockId: 'b' })
      const snapshot = graph.toSnapshot()
      const restored = BlockGraph.fromSnapshot({
        ...snapshot,
        blocks: snapshot.blocks.map((block) => ({ ...block, size: { width: 720, height: 460 } })),
        terminalGroups: [
          {
            id: 'g',
            type: 'terminal-group',
            name: 'Group',
            isCollapsed: false,
            position: { x: 68, y: 44 },
            size: { width: 1568, height: 612 },
            memberBlockIds: ['a', 'b']
          }
        ]
      }).toSnapshot()
      expect(restored.terminalGroups[0]).toMatchObject({
        position: { x: 68, y: 44 },
        size: { width: 1268, height: 432 }
      })
      expect(restored.blocks.map((block) => block.position)).toEqual(
        snapshot.blocks.map((block) => block.position)
      )
      expect(BlockGraph.fromSnapshot(restored).toSnapshot()).toEqual(restored)
    }
  )

  it.each([false, true])(
    'applies workflow defaults when connected and restored, grouped=%s',
    (grouped) => {
      const graph = BlockGraph.createDefault({ projectId: 'project', workspaceId: 'main' })
      for (const id of ['a', 'b', 'custom'])
        graph.createTerminalBlock({
          id,
          name: id,
          description: '',
          position: { x: 100, y: 100 },
          ...(id === 'custom' ? { size: { width: 640, height: 380 } } : {})
        })
      if (grouped)
        graph.createTerminalGroup({
          id: 'group',
          name: 'Group',
          memberBlockIds: ['a', 'b', 'custom']
        })
      graph.connectTerminalBlocks({ sourceBlockId: 'a', targetBlockId: 'b' })
      graph.connectTerminalBlocks({ sourceBlockId: 'b', targetBlockId: 'custom' })
      expect(graph.blocks.map((block) => block.size)).toEqual([
        { width: 420, height: 280 },
        { width: 420, height: 280 },
        { width: 640, height: 380 }
      ])
      const snapshot = graph.toSnapshot()
      const restored = BlockGraph.fromSnapshot({
        ...snapshot,
        blocks: snapshot.blocks.map((block) => ({
          ...block,
          size: block.id === 'custom' ? block.size : { width: 720, height: 460 }
        }))
      })
      expect(restored.blocks.map((block) => block.size)).toEqual(
        graph.blocks.map((block) => block.size)
      )
      for (const block of restored.blocks)
        expect(terminalBlockVisibleSize({ ...block, isCollapsed: true })).toEqual({
          width: 220,
          height: 44
        })
    }
  )
  it.each([false, true])(
    'resets workflow size on every reopen while preserving standalone size, grouped=%s',
    (grouped) => {
      const graph = BlockGraph.createDefault({ projectId: 'project', workspaceId: 'main' })
      for (const id of ['a', 'b', 'independent', 'custom', 'custom-independent'])
        graph.createTerminalBlock({
          id,
          name: id,
          description: '',
          position: { x: 100, y: 100 },
          ...(id.startsWith('custom') ? { size: { width: 640, height: 380 } } : {})
        })
      graph.connectTerminalBlocks({ sourceBlockId: 'a', targetBlockId: 'b' })
      graph.connectTerminalBlocks({ sourceBlockId: 'b', targetBlockId: 'custom' })
      if (grouped)
        graph.createTerminalGroup({
          id: 'group',
          name: 'App',
          memberBlockIds: ['a', 'b', 'custom', 'independent', 'custom-independent']
        })
      const independentSize = grouped ? { width: 420, height: 280 } : { width: 720, height: 460 }
      expect(graph.blocks.find((block) => block.id === 'independent')?.size).toEqual(
        independentSize
      )
      for (const original of graph.blocks) {
        graph.resizeTerminalBlock(original.id, {
          position: original.position,
          size: original.size,
          isCollapsed: true
        })
        const compact = graph.blocks.find((block) => block.id === original.id)!
        graph.resizeTerminalBlock(compact.id, {
          position: compact.position,
          size: compact.size,
          isCollapsed: false
        })
      }
      expect(graph.blocks.find((block) => block.id === 'a')?.size).toEqual({
        width: 420,
        height: 280
      })
      expect(graph.blocks.find((block) => block.id === 'b')?.size).toEqual({
        width: 420,
        height: 280
      })
      expect(graph.blocks.find((block) => block.id === 'independent')?.size).toEqual(
        independentSize
      )
      expect(graph.blocks.find((block) => block.id === 'custom')?.size).toEqual({
        width: 420,
        height: 280
      })
      expect(graph.blocks.find((block) => block.id === 'custom-independent')?.size).toEqual({
        width: 640,
        height: 380
      })
      expect(BlockGraph.fromSnapshot(graph.toSnapshot()).toSnapshot()).toEqual(graph.toSnapshot())
    }
  )

  it('resets expanded workflow members when a combination opens, preserving standalone terminals', () => {
    const graph = BlockGraph.createDefault({ projectId: 'project', workspaceId: 'main' })
    for (const id of ['a', 'b', 'independent'])
      graph.createTerminalBlock({ id, name: id, description: '', position: { x: 100, y: 100 } })
    graph.connectTerminalBlocks({ sourceBlockId: 'a', targetBlockId: 'b' })
    graph.createTerminalGroup({
      id: 'group',
      name: 'App',
      memberBlockIds: ['a', 'b', 'independent']
    })
    for (const block of graph.blocks)
      graph.resizeTerminalBlock(block.id, {
        position: block.position,
        size: { width: 640, height: 380 }
      })
    const resized = graph.toSnapshot()
    graph.setTerminalGroupCollapsed('group', false)
    expect(graph.toSnapshot()).toEqual(resized)
    graph.setTerminalGroupCollapsed('group', true)
    graph.setTerminalGroupCollapsed('group', false)
    expect(graph.blocks.find((block) => block.id === 'a')?.size).toEqual({
      width: 420,
      height: 280
    })
    expect(graph.blocks.find((block) => block.id === 'independent')?.size).toEqual({
      width: 640,
      height: 380
    })
  })

  it.each([false, true])(
    'keeps manual resize until the next reopen, changedInput=%s',
    (changedInput) => {
      let graph = BlockGraph.createDefault({ projectId: 'project', workspaceId: 'main' })
      for (const id of ['a', 'b'])
        graph.createTerminalBlock({ id, name: id, description: '', position: { x: 100, y: 100 } })
      graph.connectTerminalBlocks({ sourceBlockId: 'a', targetBlockId: 'b' })
      for (const size of [
        { width: 640, height: 380 },
        { width: 500, height: 300 }
      ]) {
        let block = graph.blocks[0]!
        graph.resizeTerminalBlock(block.id, { position: block.position, size })
        graph = BlockGraph.fromSnapshot(graph.toSnapshot())
        expect(graph.blocks[0]!.size).toEqual(size)
        block = graph.blocks[0]!
        graph.resizeTerminalBlock(block.id, { position: block.position, size, isCollapsed: true })
        block = graph.blocks[0]!
        graph.resizeTerminalBlock(block.id, {
          position: block.position,
          size: changedInput ? { width: 600, height: 400 } : size,
          isCollapsed: false
        })
        expect(graph.blocks[0]!.size).toEqual({ width: 420, height: 280 })
      }
    }
  )
})
