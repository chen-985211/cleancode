// @vitest-environment node
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import type * as FileSystem from 'node:fs/promises'
import { mkdtemp, open, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import {
  readWorkspaceFile,
  saveWorkspaceFile
} from '../../../../src/contexts/project/infrastructure/filesystem/WorkspaceFileContents'
import { workspaceFileReplacement } from '../../../../src/contexts/project/infrastructure/filesystem/WorkspaceFileReplacement'

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof FileSystem>()
  return { ...fs, open: vi.fn(fs.open) }
})

const exec = promisify(execFile)
let root: string
let target: string
let revision: string
beforeEach(async () => {
  root = await mkdtemp(join(await realpath(tmpdir()), 'cleancode-replace-'))
  target = join(root, 'notes')
  await writeFile(target, 'original')
  const { preview } = await readWorkspaceFile(root, 'notes')
  if (preview.kind !== 'text') throw new Error('Expected text')
  revision = preview.revision
})
afterEach(async () => {
  vi.mocked(open).mockReset()
  await rm(root, { recursive: true, force: true })
})

it('retains an external atomic save after the final version read', async () => {
  const external = join(root, 'external')
  await writeFile(external, 'external version')
  const fs = await vi.importActual<typeof FileSystem>('node:fs/promises')
  let reads = 0
  vi.mocked(open).mockImplementation(async (path, flags, mode) => {
    const handle = await fs.open(path, flags, mode)
    if (path === target && typeof flags === 'number' && flags & constants.O_RDWR && ++reads === 2) {
      const close = handle.close.bind(handle)
      handle.close = async () => {
        await close()
        await rename(external, target)
      }
    }
    return handle
  })
  const result = await saveWorkspaceFile(root, 'notes', {
    text: 'local draft',
    expectedRevision: revision
  })
  expect(reads).toBe(2)
  expect(result).toMatchObject({
    kind: 'conflict',
    current: { kind: 'text', text: 'external version' }
  })
  expect(await readFile(target, 'utf8')).toBe('external version')
})

it('restores the displaced file when its replacement permissions cannot be verified', async () => {
  const native = await workspaceFileReplacement()
  const exchange = native.exchange.bind(native)
  const publication = vi.spyOn(native, 'exchange').mockImplementationOnce(async (...args) => ({
    ...(await exchange(...args)),
    accessPreserved: false
  }))
  try {
    await expect(
      saveWorkspaceFile(root, 'notes', { text: 'draft', expectedRevision: revision })
    ).rejects.toMatchObject({ code: 'WORKSPACE_FILE_SAVE_FAILED' })
    expect(await readFile(target, 'utf8')).toBe('original')
  } finally {
    publication.mockRestore()
  }
})

it('keeps ignored file contents out of the Git index throughout replacement', async () => {
  await exec('git', ['-C', root, 'init', '-q'])
  await writeFile(join(root, '.gitignore'), 'notes\n')
  const add = () => exec('git', ['-C', root, 'add', '-A'])
  const result = await saveWorkspaceFile(
    root,
    'notes',
    { text: 'edited', expectedRevision: revision },
    async () => {
      await add()
    }
  )
  expect(result.kind).toBe('saved')
  expect((await exec('git', ['-C', root, 'ls-files'])).stdout.trim()).toBe('.gitignore')
})

it.runIf(process.platform === 'darwin')(
  'preserves user metadata and the resource fork on macOS',
  async () => {
    await exec('xattr', ['-w', 'com.cleancode.test', 'metadata', target])
    await writeFile(target + '/..namedfork/rsrc', 'resource data')
    expect(
      (await saveWorkspaceFile(root, 'notes', { text: 'edited', expectedRevision: revision })).kind
    ).toBe('saved')
    expect((await exec('xattr', ['-p', 'com.cleancode.test', target])).stdout.trim()).toBe(
      'metadata'
    )
    expect(await readFile(target + '/..namedfork/rsrc', 'utf8')).toBe('resource data')
  }
)

it.runIf(process.platform === 'darwin')(
  'preserves an explicit macOS access control entry',
  async () => {
    await exec('chmod', ['+a', 'everyone allow readattr', target])
    const acl = async () => (await exec('ls', ['-le', target])).stdout.split('\n').slice(1)
    const original = await acl()
    expect(original.join(' ')).toContain('everyone allow readattr')
    expect(
      (await saveWorkspaceFile(root, 'notes', { text: 'edited', expectedRevision: revision })).kind
    ).toBe('saved')
    expect(await acl()).toEqual(original)
  }
)

it.runIf(process.platform === 'linux')('preserves an explicit Linux POSIX ACL', async () => {
  const { default: koffi } = await import('koffi')
  const libc = koffi.load(null)
  const set = libc.func('int setxattr(const char *, const char *, const void *, size_t, int)')
  const get = libc.func('intptr_t getxattr(const char *, const char *, void *, size_t)')
  // Linux's POSIX ACL xattr contains a version followed by (tag, access bits, id) entries.
  const entries = [
    [1, 6],
    [2, 4, 65534],
    [4, 0],
    [16, 4],
    [32, 0]
  ]
  const acl = Buffer.alloc(4 + entries.length * 8)
  acl.writeUInt32LE(2)
  entries.forEach(([tag, permissions, id], index) => {
    const offset = 4 + index * 8
    acl.writeUInt16LE(tag!, offset)
    acl.writeUInt16LE(permissions!, offset + 2)
    acl.writeUInt32LE(id ?? 0xffffffff, offset + 4)
  })
  const key = 'system.posix_acl_access'
  expect(set(target, key, acl, acl.length, 0)).toBe(0)
  const tag = Buffer.from('metadata')
  expect(set(target, 'user.project-tag', tag, tag.length, 0)).toBe(0)
  expect(
    (await saveWorkspaceFile(root, 'notes', { text: 'edited', expectedRevision: revision })).kind
  ).toBe('saved')
  const saved = Buffer.alloc(acl.length)
  expect(get(target, key, saved, saved.length)).toBe(acl.length)
  expect(saved).toEqual(acl)
  const savedTag = Buffer.alloc(tag.length)
  expect(get(target, 'user.project-tag', savedTag, tag.length)).toBe(tag.length)
  expect(savedTag).toEqual(tag)
})

it.runIf(process.platform === 'win32').each(['default', 'inherited', 'protected'])(
  'preserves the %s Windows DACL across consecutive saves',
  async (inheritance) => {
    if (inheritance === 'inherited') await exec('icacls.exe', [target, '/reset'])
    if (inheritance === 'protected') {
      await exec('icacls.exe', [target, '/inheritance:d'])
      await exec('icacls.exe', [target, '/grant', '*S-1-5-32-546:(R)'])
    }
    const savedAclPath = join(root, 'permissions.txt')
    const acl = async () => {
      await exec('icacls.exe', [target, '/save', savedAclPath, '/q'])
      return readFile(savedAclPath, 'utf16le')
    }
    const original = await acl()
    if (inheritance === 'inherited') expect(original).toContain(';ID;')
    if (inheritance === 'protected') expect(original).toContain('D:P')
    await writeFile(target + ':project-metadata', 'metadata')
    for (const text of ['first edit', 'second edit']) {
      const result = await saveWorkspaceFile(root, 'notes', { text, expectedRevision: revision })
      expect(result.kind).toBe('saved')
      expect(await readFile(target, 'utf8')).toBe(text)
      expect(await acl()).toBe(original)
      expect(await readFile(target + ':project-metadata', 'utf8')).toBe('metadata')
      if (result.kind === 'saved') revision = result.revision
    }
  }
)
