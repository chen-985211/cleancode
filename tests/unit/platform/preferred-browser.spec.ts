import { SystemBrowsers } from '../../../src/platform/electron-main/SystemBrowsers'

it('recognizes a Windows browser installed outside Program Files and validates local programs without invoking them', async () => {
  const browsers = new SystemBrowsers({
    platform: 'win32',
    environment: {
      LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local',
      'ProgramFiles(x86)': 'C:\\Program Files (x86)'
    }
  })
  const chrome = 'C:\\Users\\test\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'
  const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  const available = new Map([
    [chrome, 'Google Chrome'],
    [edge, 'Microsoft Edge']
  ])
  vi.spyOn(browsers, 'check').mockImplementation(async (path) =>
    available.has(path) ? { path, name: available.get(path)! } : null
  )
  const menu = await browsers.list('chrome')
  expect(menu.selected).toBe(chrome)
  expect(menu.options.map((item) => item.path).sort()).toEqual([edge, chrome].sort())
  expect(await browsers.resolve('chrome')).toMatchObject({ path: chrome })
  expect(browsers.isPath(chrome)).toBe(true)
  for (const path of [
    'chrome.exe',
    'C:browser.exe',
    'C:/browser.exe --flag',
    'C:/bad\nfile.exe',
    'C:/test.cmd',
    'C:/test.exe:other.exe',
    '//server/browser.exe'
  ])
    expect(browsers.isPath(path), path).toBe(false)
})

const stat = vi.hoisted(() => vi.fn())
vi.mock('node:fs/promises', () => ({ stat, access: vi.fn() }))

// The Windows build of Chromium ships its own chrome.exe.
it('keeps Chromium separate from legacy Chrome on Windows even though their executable names coincide', async () => {
  const chromium = 'C:\\Program Files\\Chromium\\Application\\chrome.exe'
  const service = new SystemBrowsers({
    platform: 'win32',
    environment: { ProgramFiles: 'C:\\Program Files' }
  })
  stat.mockImplementation(async (path: string) => {
    if (path !== chromium) throw new Error('missing')
    return { isFile: () => true, size: 1024 }
  })
  expect(await service.list('chrome')).toMatchObject({
    options: [],
    selected: 'chrome',
    unavailable: true
  })
  expect(await service.resolve('chrome')).toBeNull()
  expect(await service.resolve(chromium)).toMatchObject({ name: 'Chromium' })
})

it('limits automatic suggestions to four common browsers, one path per browser, and keeps only the active custom choice', async () => {
  const service = new SystemBrowsers({ platform: 'darwin', home: '/Users/me' })
  const check = vi
    .spyOn(service, 'check')
    .mockImplementation(async (path) => ({ path, name: path.split('/').at(-1)!.slice(0, -4) }))
  const automatic = await service.list('system')
  expect(automatic.options.map((option) => option.name)).toEqual([
    'Safari',
    'Google Chrome',
    'Microsoft Edge',
    'Firefox'
  ])
  expect(automatic.options.every((option) => option.path.startsWith('/Applications/'))).toBe(true)
  expect(
    check.mock.calls.every(([path]) =>
      automatic.options.some(({ name }) => path.endsWith('/' + name + '.app'))
    )
  ).toBe(true)
  const alternate = '/Users/me/Applications/Firefox.app'
  const pinned = await service.list(alternate)
  expect(pinned.options.filter((item) => item.name === 'Firefox')).toEqual([
    { path: alternate, name: 'Firefox' }
  ])
  expect(pinned.selected).toBe(alternate)
  const custom = '/Other/Custom.app'
  const extra = await service.list(custom)
  expect(extra.options).toEqual([...automatic.options, { path: custom, name: 'Custom' }])
  expect((await service.list('system')).options).toEqual(automatic.options)
})
