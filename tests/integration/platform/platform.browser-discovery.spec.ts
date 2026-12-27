import { access, chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SystemBrowsers } from '../../../src/platform/electron-main/SystemBrowsers'

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), 'browser detection-'))
  const marker = join(root, 'executed')
  const program = async (path: string) =>
    writeFile(path, '#!/bin/sh\ntouch "' + marker + '"\n', { mode: 0o755 })
  return { root, marker, program }
}

it.skipIf(process.platform === 'win32')(
  'discovers installed browsers in absolute PATH entries without running them and follows an exact choice across deletion and recovery',
  async ({ onTestFinished }) => {
    const { root, marker, program } = await workspace()
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const other = join(root, 'second')
    await mkdir(other)
    const first = join(root, 'firefox')
    const second = join(other, 'firefox')
    const custom = join(root, 'my own browser')
    await program(first)
    await program(second)
    await program(custom)
    const disabled = join(root, 'google-chrome')
    await writeFile(disabled, 'not executable', { mode: 0o644 })
    const service = new SystemBrowsers({
      platform: 'linux',
      environment: { PATH: [root, 'relative', root, other].join(':') },
      home: root,
      defaultBrowser: async () => ({ name: 'Firefox' })
    })
    const list = await service.list('firefox')
    expect(list.system?.name).toBe('Firefox')
    expect(list.selected).toBe(first)
    expect(
      list.options.filter((item) => item.path.startsWith(root)).map((item) => item.path)
    ).toEqual([first])
    expect((await service.resolve('firefox'))?.path).toBe(first)
    expect(await service.resolve('system')).toBeNull()
    expect((await service.list(custom)).options.map((item) => item.path)).toContain(custom)
    expect(await service.check(root)).toBeNull()
    expect(await service.check(first + ' --args')).toBeNull()
    expect(await service.check(disabled)).toBeNull()
    await chmod(custom, 0o644)
    expect((await service.list(custom)).unavailable).toBe(true)
    await rm(first)
    expect(await service.resolve(first)).toBeNull()
    expect(await service.list(first)).toMatchObject({ unavailable: true, selected: first })
    expect((await service.resolve('firefox'))?.path).toBe(second)
    await program(first)
    expect((await service.resolve(first))?.path).toBe(first)
    await expect(access(marker)).rejects.toThrow()
  }
)

it.runIf(process.platform === 'darwin')(
  'checks HTTP-capable application bundles including paths with spaces and rejects missing executables or non-browser apps',
  async ({ onTestFinished }) => {
    const { root, marker, program } = await workspace()
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const app = join(root, 'Applications', 'Google Chrome.app')
    const contents = join(app, 'Contents')
    const executable = join(contents, 'MacOS', 'My Browser')
    await mkdir(join(contents, 'MacOS'), { recursive: true })
    const plist = async (scheme: string) =>
      writeFile(
        join(contents, 'Info.plist'),
        JSON.stringify({
          CFBundleExecutable: 'My Browser',
          CFBundleURLTypes: [{ CFBundleURLSchemes: [scheme] }]
        })
      )
    const service = new SystemBrowsers({
      platform: 'darwin',
      home: root,
      defaultBrowser: async () => {
        throw new Error('unknown default')
      }
    })
    expect(await service.check(app)).toBeNull()
    await plist('https')
    expect(await service.check(app)).toBeNull()
    await program(executable)
    expect(await service.check(app)).toEqual({ name: 'Google Chrome', path: app })
    const menu = await service.list('system')
    expect(menu.system).toBeNull()
    expect(menu.options.filter((item) => item.name === 'Google Chrome')).toHaveLength(1)
    expect((await service.list(app)).options).toContainEqual({ name: 'Google Chrome', path: app })
    expect(menu.unavailable).toBe(false)
    await plist('file')
    expect(await service.check(app)).toBeNull()
    expect((await service.list(app)).unavailable).toBe(true)
    await expect(access(marker)).rejects.toThrow()
  }
)

it.skipIf(process.platform === 'win32')(
  'collapses duplicate PATH aliases without replacing the pinned path, and leaves uncommon applications to the custom picker',
  async ({ onTestFinished }) => {
    const { root, program } = await workspace()
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const chrome = join(root, 'google-chrome')
    const alias = join(root, 'google-chrome-stable')
    const external = join(root, 'brave-browser')
    await program(chrome)
    await symlink(chrome, alias)
    await program(external)
    const service = new SystemBrowsers({
      platform: 'linux',
      environment: { PATH: root },
      home: root,
      defaultBrowser: async () => ({ name: 'Brave' })
    })
    const paths = async (selection: string) =>
      (await service.list(selection)).options
        .map((item) => item.path)
        .filter((path) => path.startsWith(root))
    expect(await paths('system')).toEqual([chrome])
    expect((await service.list('system')).system?.name).toBe('Brave')
    expect(await paths(external)).toEqual([chrome, external])
    expect(await paths(alias)).toEqual([alias])
    expect((await service.list(alias)).selected).toBe(alias)
    await rm(alias)
    expect(await service.list(alias)).toMatchObject({ selected: alias, unavailable: true })
    expect(await service.resolve(alias)).toBeNull()
  }
)
