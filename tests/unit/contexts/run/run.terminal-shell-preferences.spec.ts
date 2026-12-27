import { TerminalShellPreferences } from '../../../../src/contexts/run/application/services/TerminalShellPreferences'

function fixture() {
  const system = { name: 'zsh', path: '/bin/zsh' }
  const other = { name: 'zsh', path: '/opt/bin/zsh' }
  const paths = new Map([system, other].map((item) => [item.path, item]))
  const discovery = {
    system: async () => system,
    installed: vi.fn(async () => Array.from(paths.values())),
    isPath: (s: string) => s.startsWith('/'),
    check: async (s: string) => paths.get(s) ?? null
  }
  return { system, other, paths, discovery, service: new TerminalShellPreferences(discovery) }
}
it('resolves legacy names in search order without conflating equal names at different paths', async () => {
  const { service, system, other } = fixture()
  expect(await service.list('zsh')).toEqual({
    system,
    options: [system, other],
    selected: system.path,
    unavailable: false
  })
  expect(await service.forLaunch('zsh')).toEqual({ shell: system.path, fallback: false })
  expect(await service.forLaunch('fish')).toEqual({ shell: system.path, fallback: true })
})
it('rechecks only the chosen path for every launch, temporarily falls back, then recovers', async () => {
  const { service, system, other, paths, discovery } = fixture()
  expect(await service.forLaunch(other.path)).toEqual({ shell: other.path, fallback: false })
  paths.delete(other.path)
  expect(await service.forLaunch(other.path)).toEqual({ shell: system.path, fallback: true })
  paths.set(other.path, other)
  expect(await service.forLaunch(other.path)).toEqual({ shell: other.path, fallback: false })
  expect(discovery.installed).not.toHaveBeenCalled()
})
it('preserves Provider automatic PowerShell resolution when an override disappears', async () => {
  const { discovery } = fixture()
  const service = new TerminalShellPreferences({ ...discovery, providerResolvesDefault: true })
  expect(await service.forLaunch('auto')).toEqual({ shell: undefined, fallback: false })
  expect(await service.forLaunch('/missing')).toEqual({ shell: undefined, fallback: true })
})

it('uses the same legacy search order in the menu and at launch when the default is outside PATH', async () => {
  const { other, discovery } = fixture()
  const service = new TerminalShellPreferences({ ...discovery, installed: async () => [other] })
  expect((await service.list('zsh')).selected).toBe(other.path)
  expect((await service.forLaunch('zsh')).shell).toBe(other.path)
})
