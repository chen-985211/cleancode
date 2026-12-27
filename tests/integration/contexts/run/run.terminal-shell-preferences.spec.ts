import { chmod, mkdtemp, mkdir, rm, writeFile, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SystemTerminalShells } from '../../../../src/contexts/run/infrastructure/pty/SystemTerminalShells'
import { TerminalShellPreferences } from '../../../../src/contexts/run/application/services/TerminalShellPreferences'

it.skipIf(process.platform === 'win32')(
  'discovers executable files without running them and handles removal, mode changes and recovery',
  async ({ onTestFinished }) => {
    const root = await mkdtemp(join(tmpdir(), 'shell inventory-'))
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const marker = join(root, 'executed')
    const path = join(root, 'zsh')
    const file = join(root, 'custom shell')
    const config = join(root, 'shells')
    const write = async (p: string) =>
      writeFile(p, '#!/bin/sh\ntouch "' + marker + '"\n', { mode: 0o755 })
    await write(path)
    await write(file)
    await writeFile(
      config,
      ['# safe test', file, file, join(root, 'missing'), 'relative', '/usr/sbin/nologin'].join('\n')
    )
    await mkdir(join(root, 'fish'))
    const discovery = new SystemTerminalShells({
      environment: { PATH: root, SHELL: '/bin/sh' },
      shellsFile: config
    })
    const service = new TerminalShellPreferences(discovery)
    const menu = await service.list('zsh')
    expect(menu.selected).toBe(path)
    expect(menu.options.filter((s) => s.path === file)).toEqual([
      { name: 'custom shell', path: file }
    ])
    expect(menu.options.some((s) => s.path === join(root, 'fish'))).toBe(false)
    expect(await discovery.check(path + ' -c')).toBeNull()
    expect(await discovery.check('relative')).toBeNull()
    await expect(access(marker)).rejects.toThrow()
    await chmod(file, 0o644)
    expect(await service.forLaunch(file)).toEqual({ fallback: true, shell: '/bin/sh' })
    await chmod(file, 0o755)
    expect(await service.forLaunch(file)).toEqual({ fallback: false, shell: file })
    await rm(file)
    expect((await service.list(file)).unavailable).toBe(true)
    expect(await service.forLaunch(file)).toEqual({ fallback: true, shell: '/bin/sh' })
    await expect(access(marker)).rejects.toThrow()
  }
)

it('recognizes only absolute Windows executable paths and skips store aliases', () => {
  const discovery = new SystemTerminalShells({ platform: 'win32' })
  expect(discovery.isPath('C:/Program Files/PowerShell/7/pwsh.exe')).toBe(true)
  for (const path of [
    'C:cmd.exe',
    'C:/cmd.exe -c',
    'cmd.exe',
    'C:/Microsoft/WindowsApps/pwsh.exe',
    'C:/bin/foo.exe:other.exe',
    'C:/Users/test\n/bin/shell.exe',
    '//host/share/pwsh.exe'
  ]) {
    expect(discovery.isPath(path), path).toBe(false)
  }
})
