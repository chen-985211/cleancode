// @vitest-environment node
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { CanvasImages } from '../../../../src/contexts/canvas-image/application/CanvasImages'
import { FileCanvasImageRepository } from '../../../../src/contexts/canvas-image/infrastructure/FileCanvasImageRepository'

it('restores committed pixels, edits and movement under the original physical workspace', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'canvas-images-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const api = new CanvasImages(new FileCanvasImageRepository(dir))
  const scope = { projectId: 'p', workspaceId: 'a' }
  const id = randomUUID()
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6qUAAAAASUVORK5CYII='
  const position = { x: 80, y: -40 }
  const created = await api.create({ ...scope, id, png, width: 1, height: 1, position, scale: 1 })
  const edit = { ...created.edit, strokes: [{ width: 1, points: [{ x: 0, y: 0 }] }] }
  await Promise.all([
    api.edit({ ...scope, id, revision: created.revision, edit }),
    api.move({ ...scope, id, position: { x: 5, y: 8 } })
  ])
  await expect(
    api.edit({ ...scope, id, revision: created.revision, edit: created.edit })
  ).rejects.toThrow()
  const reopened = new CanvasImages(new FileCanvasImageRepository(dir))
  expect(await reopened.list(scope)).toEqual([
    { ...created, position: { x: 5, y: 8 }, edit, revision: created.revision + 1 }
  ])
  expect(await reopened.read({ ...scope, id })).toBe(png)
  for (const other of [
    { ...scope, projectId: 'q' },
    { ...scope, workspaceId: 'b' }
  ]) {
    expect(await reopened.list(other)).toEqual([])
    await expect(reopened.read({ ...other, id })).rejects.toThrow()
  }
  await reopened.remove({ ...scope, workspaceId: 'b', id })
  expect(await reopened.read({ ...scope, id })).toBe(png)
  const target = { ...scope, id }
  await Promise.all([reopened.move({ ...target, position }), reopened.remove(target)])
  await reopened.remove(target)
  await expect(reopened.move({ ...target, position })).rejects.toThrow()
  const afterRemoval = new CanvasImages(new FileCanvasImageRepository(dir))
  expect(await afterRemoval.list(scope)).toEqual([])
  await expect(afterRemoval.read(target)).rejects.toThrow()
  // Simulate quitting after the atomic removal and before the PNG is unlinked.
  await afterRemoval.create({ ...target, width: 1, height: 1, scale: 1, position, png })
  const [scopeDirectory] = await readdir(join(dir, 'canvas-images'))
  const root = join(dir, 'canvas-images', scopeDirectory!)
  await rename(join(root, id), join(root, '.removed-' + id))
  const interrupted = await mkdtemp(join(root, '.creating-'))
  await writeFile(join(interrupted, 'original.png'), 'partial')
  expect(await afterRemoval.list(scope)).toEqual([])
  expect(await readdir(root)).toEqual([])
})

it('restores healthy images alongside unreadable metadata and leaves the originals available', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'canvas-images-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const scope = { projectId: 'p', workspaceId: 'w' }
  const api = new CanvasImages(new FileCanvasImageRepository(dir))
  const command = {
    ...scope,
    width: 1,
    height: 1,
    scale: 1,
    position: { x: 1, y: 2 },
    png: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6qUAAAAASUVORK5CYII='
  }
  const healthy = await api.create({ ...command, id: randomUUID() })
  const broken = await api.create({ ...command, id: randomUUID() })
  const [folder] = await readdir(join(dir, 'canvas-images'))
  const metadata = join(dir, 'canvas-images', folder!, broken.id, 'image.json')
  await writeFile(metadata, '{')
  expect(await api.list(scope)).toEqual([healthy])
  expect(await api.restore(scope)).toEqual({ images: [healthy], unreadableIds: [broken.id] })
  expect(await readFile(metadata, 'utf8')).toBe('{')
  expect(await api.read({ ...scope, id: broken.id })).toBe(command.png)
})
