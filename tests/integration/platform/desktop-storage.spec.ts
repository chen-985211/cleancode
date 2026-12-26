import { mkdtemp, mkdir, rm, writeFile, symlink, utimes, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  measureWorkspace,
  pruneRotatedLogs
} from '../../../src/platform/electron-main/desktopStorage'
it('counts regular files without following links and expires only old rotated logs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'storage-test-'))
  try {
    const logs = join(dir, 'logs')
    await mkdir(logs)
    const now = Date.now()
    for (const name of [
      'main.log',
      'main.log.1',
      'main.log.2',
      'main.log.3',
      'main.log.4',
      'agent-audit.jsonl'
    ]) {
      const path = join(logs, name)
      await writeFile(path, 'abc')
      const date = new Date(now - (name === 'main.log.1' ? 7 : 8) * 86400000)
      await utimes(path, date, date)
    }
    await symlink(logs, join(dir, 'linked'), 'junction')
    expect(await measureWorkspace(dir)).toEqual({ bytes: 18, partial: false })
    expect(await measureWorkspace(join(dir, 'missing'))).toMatchObject({ partial: true })
    await pruneRotatedLogs(dir, 'keep', now)
    expect(await readdir(logs)).toHaveLength(6)
    await pruneRotatedLogs(dir, '7', now)
    expect((await readdir(logs)).sort()).toEqual([
      'agent-audit.jsonl',
      'main.log',
      'main.log.1',
      'main.log.4'
    ])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
