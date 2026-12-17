// @vitest-environment node
import { posix } from 'node:path'
import * as reviews from '../../../../src/contexts/canvas-diagram/application/diagramReview'
import { readStaticImports } from '../../../../src/contexts/canvas-diagram/infrastructure/readStaticImports'
const nodes = ['app.ts', 'core/index.ts', 'ui.tsx'].map((path) => ({
  id: path[0]!,
  label: path,
  source: { path: posix.join('src', path) }
}))
const before = {
  title: 'Example',
  nodes,
  edges: [
    { from: 'a', to: 'c', label: 'fetch' },
    { from: 'a', to: 'c', label: 'save' }
  ]
}
it('compares only verified static import statements against the linked files and marks partial coverage', async () => {
  const read = vi.fn(async (path: string) => {
    if (path.endsWith('tsx')) throw new Error('no longer exists')
    if (path === 'src/app.ts')
      return "import { type A } from './core'\n// import './ui'\nconst note = \"import './ui'\""
    return "export * from '../app.js'"
  })
  const result = await reviews.reviewImports(
    before,
    read,
    readStaticImports,
    new AbortController().signal
  )
  expect(result.failed).toEqual(['src/ui.tsx'])
  expect(result.relations).toEqual([
    { from: 'src/app.ts', to: 'src/core/index.ts', drawn: true },
    { from: 'src/core/index.ts', to: 'src/app.ts', drawn: false }
  ])
  expect(read).toHaveBeenCalledTimes(3)
})

it('stops reading as soon as a workspace review is cancelled', async () => {
  const controller = new AbortController()
  const read = vi.fn(async () => {
    controller.abort()
    return 'import "./core"'
  })
  const parse = vi.fn()
  await expect(reviews.reviewImports(before, read, parse, controller.signal)).rejects.toMatchObject(
    { name: 'AbortError' }
  )
  expect(read).toHaveBeenCalledTimes(1)
  expect(parse).not.toHaveBeenCalled()
})
