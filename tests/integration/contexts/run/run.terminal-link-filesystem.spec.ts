import { PreviewTerminalFileUseCase } from '../../../../src/contexts/run/application/use-cases/PreviewTerminalFileUseCase'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { NodeTerminalLinkFileSystemAdapter } from '../../../../src/contexts/run/infrastructure/filesystem/NodeTerminalLinkFileSystemAdapter'

describe('terminal link filesystem adapter', () => {
  it('returns canonical relative segments so symlink escapes remain visible to policy', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cleancode-terminal-links-'))
    const workspace = join(root, 'workspace')
    const outside = join(root, 'outside')
    await mkdir(workspace)
    await mkdir(outside)

    try {
      await writeFile(join(workspace, 'inside.ts'), 'inside')
      await writeFile(join(outside, 'secret.ts'), 'outside')
      await symlink(outside, join(workspace, 'escaped'), 'junction')
      const adapter = new NodeTerminalLinkFileSystemAdapter()

      await expect(
        adapter.resolve({
          rawPath: './inside.ts',
          workingDirectory: workspace,
          workspaceDirectory: workspace
        })
      ).resolves.toMatchObject({ kind: 'file', relativeSegments: ['inside.ts'] })
      await expect(
        adapter.resolve({
          rawPath: './escaped/secret.ts',
          workingDirectory: workspace,
          workspaceDirectory: workspace
        })
      ).resolves.toMatchObject({ relativeSegments: ['..', 'outside', 'secret.ts'] })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

it('previews only bounded local images and source snippets inside the terminal workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cc-preview-'))
  const workspaceDirectory = join(root, 'workspace')
  const workingDirectory = join(workspaceDirectory, 'src')
  const identity = {
    projectId: 'p',
    workspaceId: 'w',
    blockId: 'b',
    sessionId: 's',
    runId: 'r',
    generation: 2,
    viewId: 'v'
  }
  try {
    await mkdir(workingDirectory, { recursive: true })
    await writeFile(
      join(workingDirectory, 'a.ts'),
      Array.from({ length: 80 }, (_, i) => 'line ' + (i + 1)).join('\n')
    )
    await writeFile(join(workingDirectory, 'binary.ts'), Buffer.from([0, 4]))
    await writeFile(join(workingDirectory, 'home.test.ts'), 'const n=0')
    await writeFile(join(workingDirectory, 'large.ts'), 'a'.repeat(2 * 1024 * 1024))
    await writeFile(join(workingDirectory, 'fake.png'), 'not an image')
    await writeFile(join(root, 'private.ts'), 'secret')
    await symlink(root, join(workingDirectory, 'escape'), 'junction')
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    )
    await writeFile(join(workspaceDirectory, '图.png'), png)
    const service = new PreviewTerminalFileUseCase(
      { getTerminalLinkContext: async () => ({ workspaceDirectory, workingDirectory }) },
      new NodeTerminalLinkFileSystemAdapter()
    )
    const preview = (rawTarget: string, kind: 'code' | 'image' = 'code') =>
      service.execute({ ...identity, rawTarget, kind })
    expect(await preview('./a.ts:41:4')).toMatchObject({
      kind: 'code',
      language: 'typescript',
      line: 41,
      firstLine: 37,
      text: expect.stringContaining('line 41')
    })
    expect(await preview('a.ts')).toMatchObject({ kind: 'code', firstLine: 1 })
    expect(await preview('home.test.ts:1')).toMatchObject({ kind: 'code', line: 1 })
    expect(await preview('../图.png', 'image')).toMatchObject({
      kind: 'image',
      mime: 'image/png',
      bytes: new Uint8Array(png)
    })
    for (const path of [
      '../../private.ts',
      'escape/private.ts',
      './absent.ts',
      './large.ts',
      './binary.ts',
      'https://test/a.ts',
      './a.ts:0',
      './a.ts:200',
      './fake.png',
      './'
    ]) {
      expect(await preview(path), path).toBeNull()
    }
    expect(await preview('./fake.png', 'image')).toBeNull()
    expect(await preview('./a.ts', 'image')).toBeNull()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
