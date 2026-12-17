import * as reviews from '../../../../src/contexts/canvas-diagram/application/diagramReview'
const nodes = ['app.ts', 'core/index.ts', 'ui.tsx'].map((path) => ({
  id: path[0]!,
  label: path
}))
const request = { from: 'a', to: 'c', label: 'fetch' }
const response = { from: 'a', to: 'c', label: 'save' }
const before = {
  title: 'Example',
  nodes,
  edges: [request, response]
}
it('compares nodes by identity and matches parallel relationships before classifying changes', () => {
  const changes = reviews.compareDiagrams(before, {
    ...before,
    nodes: [nodes[0]!, { ...nodes[1]!, label: 'Renamed' }, { id: 'x', label: 'new' }],
    edges: [before.edges[1]!, { from: 'a', to: 'c', label: 'load' }]
  })
  expect(changes.map((c) => c.change).sort()).toEqual(['added', 'changed', 'changed', 'removed'])
  expect(reviews.compareDiagrams(before, before)).toEqual([])
})

it('identifies changes to properties even when the label did not change', () => {
  const changed = reviews.compareDiagrams(before, {
    ...before,
    nodes: [{ ...nodes[0]!, group: 'Gateway', tag: 'HTTP' }, ...nodes.slice(1)],
    edges: [{ ...before.edges[0]!, variant: 'async' }, before.edges[1]!]
  })
  expect(changed).toMatchObject([
    { properties: expect.arrayContaining(['group', 'tag']) },
    { properties: ['variant'] }
  ])
})
it('reports a swap in the order of sequence messages even when all the messages are present', () => {
  const source = { ...before, kind: 'sequence' as const }
  expect(
    reviews.compareDiagrams(source, { ...source, edges: [...before.edges].reverse() })
  ).toMatchObject([{ properties: ['messageOrder'] }])
})

const cleanup = { from: 'c', to: 'a', label: 'cleanup' }
const renamed = { ...request, label: 'retry' }
it.each([
  { old: [request, response], next: [response, request, cleanup], delta: 'added' },
  { old: [request, cleanup, response], next: [response, request], delta: 'removed' },
  { old: [request, response], next: [response, renamed], delta: 'changed' },
  { old: [request, response, request], next: [request, request, response, cleanup], delta: 'added' }
])('reports message reordering alongside other changes ($delta)', ({ old, next, delta }) => {
  const source = { ...before, kind: 'sequence' as const, edges: old }
  const changes = reviews.compareDiagrams(source, { ...source, edges: next })
  expect(changes.filter((c) => c.properties?.includes('messageOrder'))).toHaveLength(1)
  expect(changes.filter((c) => !c.properties?.includes('messageOrder'))).toMatchObject([
    { change: delta }
  ])
})
it('does not infer a reorder from inserting or deleting an identical message', () => {
  const source = { ...before, kind: 'sequence' as const }
  const repeated = { ...source, edges: [response, request, response] }
  expect(reviews.compareDiagrams(source, repeated)).toMatchObject([{ change: 'added' }])
  expect(reviews.compareDiagrams(repeated, source)).toMatchObject([{ change: 'removed' }])
})
it('ignores insertions, deletions and interleaving across independent sequence views', () => {
  const nested = { from: 'child', to: 'child', label: 'local' }
  const source = {
    ...before,
    kind: 'sequence' as const,
    nodes: [...nodes, { id: 'child', parentId: 'a', label: 'Child' }],
    edges: [request, nested, response]
  }
  for (const edges of [
    [nested, request, response],
    [cleanup, request, response, nested],
    [response, nested]
  ]) {
    expect(
      reviews.compareDiagrams(source, { ...source, edges }).flatMap((c) => c.properties)
    ).not.toContain('messageOrder')
  }
})
