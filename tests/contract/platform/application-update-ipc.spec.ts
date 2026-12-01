import { registerApplicationUpdateIpc } from '../../../src/platform/electron-main/applicationUpdateIpc'
import type { IpcMainLike } from '../../../src/platform/ipc/registerIpcHandler'

describe('application update IPC boundary', () => {
  function harness(trusted = true) {
    const handlers = new Map<string, Parameters<IpcMainLike['handle']>[1]>()
    const snapshot = { revision: 1, status: 'ready' as const, version: '0.2.0', percent: 100 }
    const service = {
      getSnapshot: () => snapshot,
      subscribe: vi.fn(() => () => undefined),
      check: vi.fn(async () => snapshot),
      download: vi.fn(async () => snapshot),
      install: vi.fn(async () => snapshot),
      claimPrompt: vi.fn(() => true),
      dispose: vi.fn()
    }
    registerApplicationUpdateIpc({
      ipcMain: {
        handle: (channel, handler) => {
          handlers.set(channel, handler)
        }
      },
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      isTrustedSender: () => trusted,
      service
    })
    return {
      service,
      call: (action: string, command?: unknown) =>
        handlers.get(
          action === 'claimPrompt'
            ? 'cleancode:claim-application-update-prompt'
            : `cleancode:${action}-application-update`
        )!(null, command)
    }
  }
  describe.each(['download', 'install', 'claimPrompt'] as const)('%s', (action) => {
    it.each([
      undefined,
      null,
      {},
      { version: 1 },
      { version: '0.2.0', url: 'https://untrusted.invalid' },
      { version: 'x'.repeat(100) }
    ])('rejects malformed commands (%j)', async (command) => {
      const { call, service } = harness()
      expect(await call(action, command)).toMatchObject({
        ok: false,
        error: { code: 'INVALID_IPC_COMMAND' }
      })
      expect(service[action]).not.toHaveBeenCalled()
    })
  })
  it.each(['get', 'check', 'download', 'install', 'claimPrompt'])(
    'rejects %s from an untrusted sender',
    async (action) => {
      const { call, service } = harness(false)
      expect(
        await call(
          action,
          action === 'get' || action === 'check' ? undefined : { version: '0.2.0' }
        )
      ).toMatchObject({ ok: false })
      expect(service.install).not.toHaveBeenCalled()
      expect(service.download).not.toHaveBeenCalled()
      expect(service.check).not.toHaveBeenCalled()
      expect(service.claimPrompt).not.toHaveBeenCalled()
    }
  )
  it('returns the main-process prompt claim result for the exact version', async () => {
    const { call, service } = harness()
    expect(await call('claimPrompt', { version: '0.2.0' })).toMatchObject({ ok: true, value: true })
    expect(service.claimPrompt).toHaveBeenCalledExactlyOnceWith('0.2.0')
  })
  it.each(['download', 'install'] as const)('forwards the exact version for %s', async (action) => {
    const { call, service } = harness()
    expect(await call(action, { version: '0.2.0' })).toMatchObject({
      ok: true,
      value: { status: 'ready' }
    })
    expect(service[action]).toHaveBeenCalledExactlyOnceWith('0.2.0')
  })
  it('does not accept a renderer-supplied update address', async () => {
    const { call } = harness()
    expect(await call('check', { url: 'https://untrusted.invalid' })).toMatchObject({ ok: false })
  })
})
