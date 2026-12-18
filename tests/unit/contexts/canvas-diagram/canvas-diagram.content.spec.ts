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
it.each([{ line: 10 }, { line: 24, endLine: 32 }, { line: 10, endLine: 32 }])(
  'accepts a nested implementation range %o',
  (focus) => {
    const node = { ...child, source: { ...child.source, focus } }
    expect(
      reviseDiagram(original, { id: original.id, revision: 1, nodes: [node] }).nodes
    ).toContainEqual(node)
  }
)
it.each([
  { focus: { line: 2 } },
  { line: 10, focus: { line: 11 } },
  ...[
    { line: 9 },
    { line: 20, endLine: 33 },
    { line: 20, endLine: 19 },
    { line: 10.5 },
    { endLine: 11 },
    { line: 11, extra: true },
    null
  ].map((focus) => ({ line: 10, endLine: 32, focus }))
])('rejects invalid or unbounded implementation ranges %o', (source) => {
  expect(() =>
    validateDiagram({
      ...original,
      nodes: [root, { ...child, source: { path: 'src/view.tsx', ...source } }, api]
    })
  ).toThrow()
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

const entity = { ...root, fields: [{ name: 'id', type: 'UUID', key: 'PK' }] }
const relation = { from: root.id, to: api.id, fromCardinality: '1', toCardinality: '0..*' }
it('keeps entity keys and cardinality through revisions and accepts class compartments', () => {
  const er = validateDiagram({ ...original, kind: 'er', nodes: [entity, api], edges: [relation] })
  expect(reviseDiagram(er, { id: er.id, revision: 1, title: 'Entities' })).toEqual({
    ...er,
    revision: 2,
    title: 'Entities'
  })
  const derived = {
    ...root,
    fields: [{ name: '-token', type: 'string' }],
    methods: ['+open(): void']
  }
  const edges = [{ from: root.id, to: api.id, relation: 'inheritance' }] as const
  expect(
    reviseDiagram(er, { id: er.id, revision: 1, kind: 'class', nodes: [derived], edges })
  ).toMatchObject({ kind: 'class', nodes: [derived, api], edges })
})

it.each([
  { fields: [{ name: 'x', key: 'guess' }] },
  { fields: [{ name: '', type: 'int' }] },
  { fields: [{ name: 'x', raw: '<html>' }] },
  { fields: [{ name: 'x', type: 3 }] },
  { fields: Array(33).fill({ name: 'x' }) },
  { methods: [''] },
  { methods: Array(33).fill('f()') }
])('rejects malformed or excessive member data %#', (extra) => {
  expect(() =>
    validateDiagram({ ...original, kind: 'class', nodes: [{ ...root, ...extra }, api] })
  ).toThrow()
})
it.each([{ fromCardinality: 'most' }, { toCardinality: '*many' }, { relation: 'unknown' }])(
  'rejects invalid relationship notation %#',
  (extra) => {
    expect(() =>
      validateDiagram({ ...original, kind: 'er', edges: [{ ...relation, ...extra }] })
    ).toThrow()
  }
)
it('accepts optional node context and distinguishes the primary route without treating a proposal as verified', () => {
  const web = { ...root, subtitle: 'renderer', tag: 'UI' }
  const edges = [{ from: 'browser', to: 'api', variant: 'primary' }]
  const value = { ...original, nodes: [web, api], edges }
  expect(validateDiagram(value)).toEqual(value)
  for (const edit of [{ subtitle: ' ' }, { tag: 'x'.repeat(33) }])
    expect(() => validateDiagram({ ...value, nodes: [{ ...web, ...edit }, api] })).toThrow()
  expect(() => validateDiagram({ ...value, edges: [{ ...edges[0], variant: 'orange' }] })).toThrow()
})
it('rejects invented or invalid timing metadata and accepts explicitly illustrative spans', () => {
  const timing = { startMs: 10, durationMs: 30, basis: 'illustrative' }
  const draw = (t: unknown) =>
    validateDiagram({ ...original, kind: 'waterfall', nodes: [{ ...root, timing: t }], edges: [] })
  expect(draw(timing).nodes[0]!.timing).toEqual(timing)
  for (const bad of [
    { startMs: 1 },
    { ...timing, durationMs: -1 },
    { ...timing, startMs: Infinity },
    { ...timing, basis: 'verified' }
  ])
    expect(() => draw(bad)).toThrow()
})
