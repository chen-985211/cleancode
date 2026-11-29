import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'

import { createElectronTestEnvironment } from './electronTestEnvironment'

export function useElectronComponentWindow(environment?: NodeJS.ProcessEnv) {
  let application: ElectronApplication | undefined
  let server: ViteDevServer | undefined
  let profile: string | undefined
  let page: Page

  beforeAll(async () => {
    profile = await mkdtemp(join(tmpdir(), 'cleancode-surface-'))
    server = await createServer({
      configFile: false,
      cacheDir: join(profile, 'vite-cache'),
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false }
    })
    await server.listen()
    application = await electron.launch({
      env: createElectronTestEnvironment(process.env, environment),
      args: [
        '--force-color-profile=srgb',
        join(process.cwd(), 'tests/fixtures/terminalRasterBrowser.mjs'),
        `--user-data-dir=${profile}`
      ]
    })
    page = await application.firstWindow()
  }, 30_000)

  afterAll(async () => {
    try {
      await application?.close()
    } finally {
      try {
        await server?.close()
      } finally {
        if (profile) await rm(profile, { recursive: true, force: true })
      }
    }
  })

  return {
    get page() {
      return page
    },
    get application() {
      return application!
    },
    get baseUrl() {
      return server!.resolvedUrls!.local[0]!
    }
  }
}
