import * as reviews from '../../../../src/contexts/canvas-diagram/application/diagramReview'
const nodes = ['app.ts', 'core/index.ts', 'ui.tsx'].map((path) => ({
  id: path[0]!,
  label: path
}))
const before = {
  title: 'Example',
  nodes,
  edges: [
    { from: 'a', to: 'c', label: 'fetch' },
    { from: 'a', to: 'c', label: 'save' }
  ]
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
