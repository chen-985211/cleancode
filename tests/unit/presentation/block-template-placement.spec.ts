import { BlockGraph } from '../../../src/contexts/block-graph/domain/aggregates/BlockGraph'
import type { BlockTemplateSnapshot } from '../../../src/contexts/block-graph/application/dto/BlockTemplateSnapshot'
import { projectBlockTemplateRects } from '../../../src/contexts/block-graph/presentation/view-models/blockTemplateGeometry'
import { resolveBlockTemplatePlacement } from '../../../src/presentation/app-shell/workbench/creation/blockTemplatePlacement'

describe('block template placement', () => {
  it('centers an unobstructed template on the clicked canvas point', () => {
    const template = createWorkflowTemplate()

    expect(
      resolveBlockTemplatePlacement({
        desiredCenter: { x: 500, y: 400 },
        occupiedRects: [],
        template
      })
    ).toEqual({ x: 340, y: 340 })
  })

  it.each([
    { name: 'equal distances', obstacles: [[0, 0]], origin: [184, 0] },
    {
      name: 'overlapping obstacles',
      obstacles: [
        [0, 0],
        [40, 0],
        [-40, 0]
      ],
      origin: [0, 184]
    },
    {
      name: 'corner between two obstacles',
      obstacles: [
        [-160, 0],
        [0, -152]
      ],
      origin: [24, 32]
    },
    {
      name: 'exact gap between touching exclusion areas',
      obstacles: [
        [0, -184],
        [0, 184]
      ],
      origin: [0, 0]
    },
    {
      name: 'thin fractional gap',
      obstacles: [
        [-183.75, 0],
        [184.25, 0]
      ],
      origin: [0.25, 0]
    }
  ])(
    'finds the closest whole footprint for $name regardless of node order',
    ({ obstacles, origin }) => {
      const workflow = createWorkflowTemplate()
      const template: BlockTemplateSnapshot = {
        ...workflow,
        type: 'terminal',
        nodes: [workflow.nodes[0]],
        connections: []
      }
      const rects = obstacles.map(([x, y], index) => ({
        id: String(index),
        position: { x, y },
        size: { width: 120, height: 120 }
      }))
      for (const occupiedRects of [rects, [...rects].reverse()]) {
        expect(
          resolveBlockTemplatePlacement({
            desiredCenter: { x: 60, y: 60 },
            occupiedRects,
            template
          })
        ).toEqual({ x: origin[0], y: origin[1] })
      }
    }
  )

  it('keeps a free gap inside a workflow available even when its outer bounds overlap', () => {
    const source = createWorkflowTemplate()
    const template = {
      ...source,
      nodes: [source.nodes[0], { ...source.nodes[1], position: { x: 520, y: 0 } }]
    }
    expect(
      resolveBlockTemplatePlacement({
        desiredCenter: { x: 320, y: 60 },
        occupiedRects: [
          { id: 'middle', position: { x: 200, y: 0 }, size: { width: 150, height: 80 } }
        ],
        template
      })
    ).toEqual({ x: 0, y: 0 })
  })

  it('moves the complete template to the nearest available position without changing layout', () => {
    const template = createWorkflowTemplate()
    const desiredCenter = { x: 500, y: 400 }
    const desiredRects = projectBlockTemplateRects(template, { x: 340, y: 340 })
    const origin = resolveBlockTemplatePlacement({
      desiredCenter,
      occupiedRects: [
        {
          id: 'existing',
          position: { x: 320, y: 320 },
          size: { width: 220, height: 160 }
        }
      ],
      template
    })
    const placedRects = projectBlockTemplateRects(template, origin)

    expect(origin).not.toEqual({ x: 340, y: 340 })
    expect(placedRects[1].position.x - placedRects[0].position.x).toBe(
      desiredRects[1].position.x - desiredRects[0].position.x
    )
    expect(placedRects[1].position.y - placedRects[0].position.y).toBe(
      desiredRects[1].position.y - desiredRects[0].position.y
    )
    expect(
      placedRects.every(
        (rect) =>
          !overlaps(rect, {
            position: { x: 320, y: 320 },
            size: { width: 220, height: 160 }
          })
      )
    ).toBe(true)
  })

  it('instantiates the same combination footprint used to avoid a lower obstacle', () => {
    const template: BlockTemplateSnapshot = {
      ...createWorkflowTemplate(),
      type: 'combination',
      connections: [],
      nodes: createWorkflowTemplate().nodes.map((node, index) => ({
        ...node,
        position: { x: index * 760, y: 0 },
        size: { width: 640, height: 360 }
      }))
    }
    const obstacle = {
      id: 'below',
      position: { x: 368, y: 900 },
      size: { width: 800, height: 300 }
    }
    const origin = resolveBlockTemplatePlacement({
      desiredCenter: { x: 1100, y: 480 },
      occupiedRects: [obstacle],
      template
    })
    const preview = projectBlockTemplateRects(template, origin)[0]!
    const graph = BlockGraph.createDefault({ projectId: 'project', workspaceId: 'main' })
    graph.instantiateBlockTemplate(template, origin)
    for (const snapshot of [
      graph.toSnapshot(),
      BlockGraph.fromSnapshot(graph.toSnapshot()).toSnapshot()
    ]) {
      const actual = snapshot.terminalGroups[0]!
      expect({ position: actual.position, size: actual.size }).toEqual({
        position: preview.position,
        size: preview.size
      })
      expect(overlaps(actual, obstacle)).toBe(false)
    }
  })

  it.each([
    { name: 'no obstacle', obstacles: [], left: 100 },
    { name: 'a fractional right edge', obstacles: [-40.75], left: 124 },
    { name: 'a fractional left edge', obstacles: [1605.25], left: 77 }
  ])(
    'preserves a fractional click layout after reading a combination near $name',
    ({ obstacles, left }) => {
      const source = createWorkflowTemplate()
      const template: BlockTemplateSnapshot = {
        ...source,
        type: 'combination',
        connections: [],
        nodes: source.nodes.map((node, index) => ({
          ...node,
          position: { x: index * 760, y: index * 220 },
          size: { width: 640, height: 360 }
        }))
      }
      const occupiedRects = obstacles.map((x) => ({
        id: 'neighbor',
        position: { x, y: 300 },
        size: { width: 100, height: 300 }
      }))
      const origin = resolveBlockTemplatePlacement({
        template,
        occupiedRects,
        desiredCenter: { x: 832.25, y: 466.75 }
      })
      const [preview] = projectBlockTemplateRects(template, origin)
      expect(preview.position).toEqual({ x: left, y: 101 })
      const graph = BlockGraph.createDefault({ projectId: 'p', workspaceId: 'w' })
      graph.instantiateBlockTemplate(template, origin)
      const placed = graph.toSnapshot()
      const restored = BlockGraph.fromSnapshot(placed).toSnapshot()
      expect(restored.blocks).toEqual(placed.blocks)
      expect(restored.terminalGroups).toEqual(placed.terminalGroups)
      expect(restored.terminalGroups[0]).toMatchObject({
        position: preview.position,
        size: preview.size
      })
    }
  )

  it.each([
    { x: 260, y: 215.75, extraHeight: 0, left: 0, top: -496 },
    { x: 260, y: 216.25, extraHeight: 0, left: 0, top: 496 },
    { x: 259.75, y: 216, extraHeight: 200, left: -584, top: 0 },
    { x: 260.25, y: 216, extraHeight: 200, left: 584, top: 0 },
    { x: 260.125, y: 215.625, extraHeight: 88, left: 0, top: -584 },
    { x: 260, y: 216, extraHeight: 88, left: 584, top: 0 }
  ])(
    'ranks aligned combination anchors by the exact click ($x, $y), padding $extraHeight',
    ({ x, y, extraHeight, left, top }) => {
      const source = createWorkflowTemplate()
      const template: BlockTemplateSnapshot = {
        ...source,
        type: 'combination',
        nodes: [{ ...source.nodes[0], size: { width: 420, height: 280 } }],
        connections: []
      }
      const origin = resolveBlockTemplatePlacement({
        template,
        desiredCenter: { x, y },
        occupiedRects: [
          {
            id: 'center',
            position: { x: 0, y: -extraHeight },
            size: { width: 520, height: 432 + 2 * extraHeight }
          }
        ]
      })
      expect(projectBlockTemplateRects(template, origin)[0].position).toEqual({ x: left, y: top })
    }
  )

  it('uses the complete combination boundary as one unchanged collision footprint', () => {
    const template: BlockTemplateSnapshot = {
      ...createWorkflowTemplate(),
      type: 'combination',
      id: 'combination-template'
    }
    const origin = resolveBlockTemplatePlacement({
      desiredCenter: { x: 500, y: 400 },
      occupiedRects: [
        {
          id: 'existing',
          position: { x: 300, y: 260 },
          size: { width: 540, height: 20 }
        }
      ],
      template
    })
    const footprint = projectBlockTemplateRects(template, origin)

    expect(footprint).toHaveLength(1)
    expect(footprint[0].size).toEqual({ width: 520, height: 320 })
    expect(
      overlaps(footprint[0], {
        position: { x: 300, y: 260 },
        size: { width: 540, height: 20 }
      })
    ).toBe(false)
  })
})

function createWorkflowTemplate(): BlockTemplateSnapshot {
  return {
    id: 'workflow-template',
    type: 'workflow',
    name: 'Build',
    description: '',
    scope: { type: 'global' },
    createdAt: '2026-07-30T00:00:00.000Z',
    updatedAt: '2026-07-30T00:00:00.000Z',
    nodes: [
      {
        templateNodeId: 'node-a',
        name: 'A',
        description: '',
        launchCommand: 'pnpm a',
        executionConfig: { mode: 'task', successExitCodes: [0], timeoutMs: null },
        position: { x: 0, y: 0 },
        size: { width: 120, height: 120 }
      },
      {
        templateNodeId: 'node-b',
        name: 'B',
        description: '',
        launchCommand: 'pnpm b',
        executionConfig: { mode: 'task', successExitCodes: [0], timeoutMs: null },
        position: { x: 200, y: 0 },
        size: { width: 120, height: 120 }
      }
    ],
    connections: [{ sourceTemplateNodeId: 'node-a', targetTemplateNodeId: 'node-b' }]
  }
}

function overlaps(
  left: {
    readonly position: { readonly x: number; readonly y: number }
    readonly size: { readonly width: number; readonly height: number }
  },
  right: {
    readonly position: { readonly x: number; readonly y: number }
    readonly size: { readonly width: number; readonly height: number }
  }
): boolean {
  return !(
    left.position.x + left.size.width <= right.position.x ||
    right.position.x + right.size.width <= left.position.x ||
    left.position.y + left.size.height <= right.position.y ||
    right.position.y + right.size.height <= left.position.y
  )
}
