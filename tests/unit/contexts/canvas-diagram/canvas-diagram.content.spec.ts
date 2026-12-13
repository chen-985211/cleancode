import {
  reviseDiagram,
  validateDiagram,
  type Diagram
} from '../../../../src/contexts/canvas-diagram/domain/Diagram'
const root = { id: 'browser', label: 'Browser' }
const child = {
  id: 'view',
  label: 'View',
  parentId: 'browser',
  source: { path: 'src/view.tsx', symbol: 'render', line: 10, endLine: 32 }
}
const api = { id: 'api', label: 'API', status: 'proposed' } as const
const original: Diagram = {
  id: 'diagram-12345678-1234-1234-1234-123456789abc',
  agentId: 'creator',
  position: { x: 20, y: 30 },
  revision: 1,
  title: 'Flow',
  nodes: [root, child, api],
  edges: [
    { from: 'browser', to: 'api' },
    { from: 'api', to: 'browser' }
  ]
}
it('accepts cycles and updates just one subview without changing the surrounding diagram', () => {
  expect(validateDiagram(original)).toEqual(original)
  expect(
    reviseDiagram(original, { id: original.id, revision: 1, nodes: [{ ...child, note: 'new' }] })
  ).toEqual({ ...original, revision: 2, nodes: [root, { ...child, note: 'new' }, api] })
})
it.each([
  { nodes: [root, root] },
  { nodes: [{ ...root, parentId: 'view' }, child, api] },
  { nodes: [root, { ...child, parentId: 'missing' }, api] },
  { edges: [{ from: 'browser', to: 'view' }] },
  { edges: [{ from: 'browser', to: 'ghost' }] },
  { nodes: [root, { ...api, status: 'assumed' }] },
  { nodes: [{ ...root, label: '  ' }, api] },
  { nodes: [{ ...root, html: '<svg/>' }, api] },
  ...['../file', '/etc/passwd', 'C:/secret', 'src/../key', 'src\\folder', 'https://url'].map(
    (path) => ({ nodes: [{ ...root, source: { path } }, api] })
  ),
  { nodes: [{ ...root, source: { path: 'file', line: 10, endLine: 5 } }, api] }
])('rejects invalid relationships and unsafe source references %#', (change) => {
  expect(() => validateDiagram({ ...original, ...change })).toThrow()
})
