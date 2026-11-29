import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import { createServer, type ViteDevServer } from 'vite'

import { createElectronTestEnvironment } from './electronTestEnvironment'

export function useElectronComponentWindow(
  environment?: NodeJS.ProcessEnv,
  review?: { directory: string; scope: string }
) {
  let application: ElectronApplication | undefined
  let server: ViteDevServer | undefined
  let profile: string | undefined
  let page: Page
  let electronVersion: string
  const rendererErrors: string[] = []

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
    if (review) {
      await mkdir(review.directory, { recursive: true })
      electronVersion = await application.evaluate(() => process.versions.electron)
      page.on('pageerror', (error) => rendererErrors.push(error.message))
    }
  }, 30_000)

  if (review) {
    beforeEach(() => {
      rendererErrors.length = 0
    })
    afterEach(async ({ task }) => {
      const { directory, scope } = review
      const name = task.name.replace(/[^a-z0-9-]+/gi, '-')
      try {
        if (task.result?.state === 'fail' && page) {
          await page.screenshot({ path: join(directory, name + '-failure.png'), timeout: 5_000 })
        }
      } finally {
        await writeFile(
          join(directory, name + '.json'),
          JSON.stringify(
            {
              electronVersion,
              scenario: task.name,
              result: task.result?.state,
              rendererErrors,
              scope
            },
            null,
            2
          )
        )
      }
    })
  }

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
