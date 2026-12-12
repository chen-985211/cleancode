import { render, screen } from '@testing-library/react'

import type { BlockTemplateSnapshot } from '../../../../src/contexts/block-graph/application/dto/BlockTemplateSnapshot'
import {
  BlockGraph,
  terminalBlockVisibleSize
} from '../../../../src/contexts/block-graph/domain/aggregates/BlockGraph'
import { BlockTemplatePlacementPreview } from '../../../../src/contexts/block-graph/presentation/components/BlockTemplatePlacementPreview'
import {
  projectBlockTemplateRects,
  resolveBlockTemplateBounds
} from '../../../../src/contexts/block-graph/presentation/view-models/blockTemplateGeometry'

describe('block template placement preview', () => {
  it.each([
    { type: 'combination', width: 720, height: 460, zoom: 0.35, collapsed: undefined },
    { type: 'combination', width: 560, height: 340, zoom: 0.8, collapsed: false },
    { type: 'combination', width: 420, height: 280, zoom: 1, collapsed: false },
    { type: 'combination', width: 640, height: 360, zoom: 1, collapsed: true },
    { type: 'workflow', width: 720, height: 460, zoom: 1.5, collapsed: false },
    { type: 'workflow', width: 420, height: 280, zoom: 1, collapsed: true }
  ] as const)(
    'matches the instantiated $type at $width × $height and $zoom zoom',
    ({ type, width, height, zoom, collapsed }) => {
      const source = createTemplate(type)
      const nodes = source.nodes.map((node, index) => ({
        ...node,
        position: { x: index * 958, y: index ? 625 : 667 },
        size: { width, height },
        isCollapsed: index ? false : collapsed
      }))
      if (type === 'combination') {
        nodes.unshift({
          ...nodes[0],
          templateNodeId: 'test',
          name: 'Run tests',
          position: { x: 188, y: 0 },
          isCollapsed: false
        })
      }
      const template = { ...source, nodes }
      const origin = { x: -120, y: 80 }
      const viewport = { x: 132, y: -17, zoom }
      const graph = BlockGraph.createDefault({ projectId: 'p', workspaceId: 'w' })
      const templateBefore = structuredClone(template)
      const { container } = render(
        <BlockTemplatePlacementPreview template={template} origin={origin} viewport={viewport} />
      )
      graph.instantiateBlockTemplate(template, origin)
      const snapshot = graph.toSnapshot()
      if (type === 'combination' && !collapsed) {
        // The independent terminal precedes the two connected nodes in this old
        // template. The dependency row goes first, with the next row left-aligned.
        expect(snapshot.blocks.map((block) => block.size)).toEqual(
          Array(3).fill({ width: 420, height: 280 })
        )
        expect(
          Object.fromEntries(snapshot.blocks.map((block) => [block.name, block.position]))
        ).toEqual({
          A: origin,
          B: { x: origin.x + 484, y: origin.y },
          'Run tests': { x: origin.x, y: origin.y + 344 }
        })
        expect(snapshot.terminalGroups[0]).toMatchObject({
          position: { x: origin.x - 32, y: origin.y - 76 },
          size: { width: 968, height: 776 }
        })
        const restored = BlockGraph.fromSnapshot(snapshot)
        restored.setTerminalGroupCollapsed(snapshot.terminalGroups[0].id, true)
        restored.setTerminalGroupCollapsed(snapshot.terminalGroups[0].id, false)
        expect(restored.blocks.map((block) => block.position)).toEqual(
          snapshot.blocks.map((block) => block.position)
        )
      }
      expect(BlockGraph.fromSnapshot(snapshot).toSnapshot()).toEqual(snapshot)
      const onScreen = (rect: {
        position: { x: number; y: number }
        size: { width: number; height: number }
      }) => ({
        left: `${rect.position.x * zoom + viewport.x}px`,
        top: `${rect.position.y * zoom + viewport.y}px`,
        width: `${rect.size.width * zoom}px`,
        height: `${rect.size.height * zoom}px`
      })
      for (const block of snapshot.blocks) {
        expect(screen.getByText(block.name).parentElement).toHaveStyle(
          onScreen({ position: block.position, size: terminalBlockVisibleSize(block) })
        )
      }
      const group = snapshot.terminalGroups[0]
      if (group) {
        expect(container.querySelector('.block-template-placement-preview__group')).toHaveStyle(
          onScreen(group)
        )
        expect(screen.getByText(template.name)).toBeVisible()
        expect(resolveBlockTemplateBounds(template, origin)).toEqual({
          ...group.position,
          ...group.size
        })
      }
      const footprint = projectBlockTemplateRects(template, origin)
      expect(footprint.map(({ position, size }) => ({ position, size }))).toEqual(
        group
          ? [{ position: group.position, size: group.size }]
          : snapshot.blocks.map((block) => ({
              position: block.position,
              size: terminalBlockVisibleSize(block)
            }))
      )
      expect(template).toEqual(templateBefore)
    }
  )

  it('keeps a quiet footprint at the pointer only while the template is displaced', () => {
    const template = createTemplate('workflow')
    const props = {
      origin: { x: 100, y: 50 },
      desiredOrigin: { x: 20, y: 10 },
      template: {
        ...template,
        nodes: template.nodes.map((node) => ({
          ...node,
          size: { width: 420, height: 280 },
          isCollapsed: true
        }))
      },
      viewport: { x: 10, y: 20, zoom: 0.5 }
    }
    const { container, rerender } = render(<BlockTemplatePlacementPreview {...props} />)
    const footprints = container.querySelectorAll('.block-template-placement-preview__requested')
    expect(footprints).toHaveLength(2)
    expect(footprints[0]).toHaveStyle({ left: '20px', top: '25px', width: '110px', height: '22px' })
    expect(footprints[1]).toHaveStyle({ left: '120px', top: '25px' })
    expect(screen.getByText('A').parentElement).toHaveStyle({ left: '60px', top: '45px' })
    expect(
      container.querySelectorAll('.block-template-placement-preview__edges path')
    ).toHaveLength(1)
    rerender(<BlockTemplatePlacementPreview {...props} desiredOrigin={{ ...props.origin }} />)
    expect(container.querySelector('.block-template-placement-preview__requested')).toBeNull()
  })

  it('uses the group boundary for the requested footprint of a combination', () => {
    const { container } = render(
      <BlockTemplatePlacementPreview
        origin={{ x: 100, y: 50 }}
        desiredOrigin={{ x: 32, y: 76 }}
        template={createTemplate('combination')}
        viewport={{ x: 10, y: 20, zoom: 0.5 }}
      />
    )
    const footprints = container.querySelectorAll('.block-template-placement-preview__requested')
    expect(footprints).toHaveLength(1)
    expect(footprints[0]).toHaveStyle({
      left: '10px',
      top: '20px',
      width: '260px',
      height: '160px'
    })
  })

  it('attaches the curve to the side midpoints of collapsed terminals', () => {
    const template = createTemplate('workflow')
    const { container } = render(
      <BlockTemplatePlacementPreview
        origin={{ x: 100, y: 50 }}
        template={{
          ...template,
          nodes: template.nodes.map((node) => ({
            ...node,
            isCollapsed: true,
            size: { width: 420, height: 280 }
          }))
        }}
        viewport={{ x: 10, y: 20, zoom: 2 }}
      />
    )
    expect(screen.getByText('A').parentElement).toHaveStyle({ width: '440px', height: '88px' })
    const edge = container.querySelector('.block-template-placement-preview__edges path')
    expect(edge?.getAttribute('d')).toMatch(/^M220,22 C/)
    expect(edge?.closest('[transform]')).toHaveAttribute('transform', 'translate(210 120) scale(2)')
  })

  it('projects nodes and connections through the supplied canvas viewport', () => {
    const { container } = render(
      <BlockTemplatePlacementPreview
        origin={{ x: 100, y: 50 }}
        template={createTemplate('workflow')}
        viewport={{ x: 10, y: 20, zoom: 2 }}
      />
    )

    expect(screen.getByText('A').parentElement).toHaveStyle({
      left: '210px',
      top: '120px',
      width: '240px',
      height: '240px'
    })
    expect(screen.getByText('B').parentElement).toHaveStyle({ left: '610px', top: '120px' })
    const connection = container.querySelector('.block-template-placement-preview__edges path')
    expect(connection?.closest('[transform]')).toHaveAttribute(
      'transform',
      'translate(210 120) scale(2)'
    )
    const path = connection?.getAttribute('d')
    expect(path).toMatch(/^M120,60 C/)
    expect(Number(path?.split(' ').at(-1)?.split(',')[0])).toBeCloseTo(195.5)
    expect(connection).toHaveAttribute('marker-end')
  })

  it('projects a combination boundary from the canonical template footprint', () => {
    const { container } = render(
      <BlockTemplatePlacementPreview
        origin={{ x: 100, y: 50 }}
        template={createTemplate('combination')}
        viewport={{ x: 10, y: 20, zoom: 2 }}
      />
    )

    expect(container.querySelector('.block-template-placement-preview__group')).toHaveStyle({
      left: '146px',
      top: '-32px',
      width: '1040px',
      height: '640px'
    })
  })
})

function createTemplate(type: BlockTemplateSnapshot['type']): BlockTemplateSnapshot {
  return {
    id: 'template-1',
    type,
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
