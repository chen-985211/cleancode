import { EventEmitter } from 'node:events'
import { createApplicationUpdateService } from '../../../src/platform/electron-main/applicationUpdateService'

function harness(guardFileEdits?: () => Promise<(() => void) | null>) {
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(async () => {
      updater.emit('update-available', { version: '0.2.0' })
    }),
    downloadUpdate: vi.fn(async () => undefined),
    quitAndInstall: vi.fn()
  })
  const prepareRestart = vi.fn<() => Promise<void>>(async () => undefined)
  const restartAfterFailedInstall = vi.fn(async () => undefined)
  const input = { updater, prepareRestart, restartAfterFailedInstall, guardFileEdits }
  const service = createApplicationUpdateService(input)
  return { updater, prepareRestart, restartAfterFailedInstall, service }
}

describe('application updates', () => {
  it('keeps the update ready if a workspace draft blocks restart', async () => {
    const { updater, prepareRestart, restartAfterFailedInstall, service } = harness(
      async () => null
    )
    await service.check()
    await service.download('0.2.0')
    updater.emit('update-downloaded', { version: '0.2.0' })
    expect((await service.install('0.2.0')).status).toBe('ready')
    expect(prepareRestart).not.toHaveBeenCalled()
    expect(restartAfterFailedInstall).not.toHaveBeenCalled()
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
  })
  it('releases the edit lock if an install is cancelled while its windows are preparing', async () => {
    const release = vi.fn()
    let finish!: (guard: () => void) => void
    const { updater, service, prepareRestart } = harness(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await service.check()
    await service.download('0.2.0')
    updater.emit('update-downloaded', { version: '0.2.0' })
    const installing = service.install('0.2.0')
    service.dispose()
    finish(release)
    await installing
    expect(release).toHaveBeenCalledOnce()
    expect(prepareRestart).not.toHaveBeenCalled()
  })
  it('grants only one automatic prompt per verified version for the application session', async () => {
    const { updater, service } = harness()
    expect(service.claimPrompt('0.2.0')).toBe(false)
    await service.check()
    await service.download('0.2.0')
    expect(service.claimPrompt('0.2.0')).toBe(false)
    updater.emit('update-downloaded', { version: '0.2.0' })
    expect(service.claimPrompt('0.1.0')).toBe(false)
    expect(service.claimPrompt('0.2.0')).toBe(true)
    expect(service.claimPrompt('0.2.0')).toBe(false)
    updater.emit('update-downloaded', { version: '0.2.0' })
    expect(service.claimPrompt('0.2.0')).toBe(false)
    service.dispose()
    expect(service.claimPrompt('0.2.0')).toBe(false)
    const nextSession = harness()
    await nextSession.service.check()
    await nextSession.service.download('0.2.0')
    nextSession.updater.emit('update-downloaded', { version: '0.2.0' })
    expect(nextSession.service.claimPrompt('0.2.0')).toBe(true)
  })
  it('downloads an available release and waits for verified download completion before allowing install', async () => {
    const { updater, restartAfterFailedInstall, service } = harness()
    await expect(service.check()).resolves.toMatchObject({ status: 'available', version: '0.2.0' })
    await service.check()
    await service.download('0.1.0')
    expect(updater.downloadUpdate).not.toHaveBeenCalled()
    updater.emit('update-downloaded', { version: '0.2.0' })
    expect(service.getSnapshot().status).toBe('available')
    await Promise.all([service.download('0.2.0'), service.download('0.2.0')])
    expect(updater.downloadUpdate).toHaveBeenCalledOnce()
    expect(service.getSnapshot()).toMatchObject({ status: 'downloading', version: '0.2.0' })
    updater.emit('download-progress', { percent: 42.7 })
    expect(service.getSnapshot()).toMatchObject({ status: 'downloading', percent: 42.7 })
    updater.emit('download-progress', { percent: 100 })
    expect(service.getSnapshot().status).toBe('verifying')
    await service.install('0.2.0')
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    updater.emit('update-downloaded', { version: '0.2.0' })
    expect(service.getSnapshot().status).toBe('ready')
    await service.install('0.2.0')
    expect(updater.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true)
    expect(restartAfterFailedInstall).not.toHaveBeenCalled()
  })

  it('keeps downloads unavailable before discovery, after a failed check, and when already up to date', async () => {
    const { service, updater } = harness()
    await service.download('0.2.0')
    updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'))
    await expect(service.check()).resolves.toMatchObject({
      status: 'error',
      error: 'check',
      version: null
    })
    await service.download('0.2.0')
    updater.checkForUpdates.mockImplementationOnce(async () => {
      updater.emit('update-not-available', { version: '0.1.0' })
    })
    await expect(service.check()).resolves.toMatchObject({ status: 'idle', version: null })
    await service.download('0.2.0')
    expect(updater.downloadUpdate).not.toHaveBeenCalled()
  })

  it('coalesces checks, ignores regressing progress and ignores late events after readiness', async () => {
    const { updater, service } = harness()
    await Promise.all([service.check(), service.check()])
    expect(updater.checkForUpdates).toHaveBeenCalledOnce()
    await service.download('0.2.0')
    updater.emit('download-progress', { percent: 75 })
    updater.emit('download-progress', { percent: 25 })
    updater.emit('download-progress', { percent: NaN })
    expect(service.getSnapshot().percent).toBe(75)
    updater.emit('update-downloaded', { version: '0.2.0' })
    updater.emit('download-progress', { percent: 99 })
    updater.emit('update-downloaded', { version: '0.1.0' })
    expect(service.getSnapshot()).toMatchObject({ status: 'ready', version: '0.2.0', percent: 100 })
    await service.check()
    expect(updater.checkForUpdates).toHaveBeenCalledOnce()
  })

  it('requires confirmation of the exact ready version and finishes runtime shutdown before installing once', async () => {
    const { updater, prepareRestart, service } = harness()
    let finish: () => void = () => undefined
    prepareRestart.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    await service.check()
    await service.download('0.2.0')
    updater.emit('update-downloaded', { version: '0.2.0' })
    await service.install('0.1.0')
    expect(prepareRestart).not.toHaveBeenCalled()
    const installing = service.install('0.2.0')
    await service.install('0.2.0')
    expect(prepareRestart).toHaveBeenCalledOnce()
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    finish()
    await installing
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
  })

  it('retains failures for retry and releases every listener on disposal', async () => {
    const { updater, service } = harness()
    updater.downloadUpdate.mockRejectedValueOnce(new Error('network'))
    await service.check()
    await service.download('0.2.0')
    await expect(service.check()).resolves.toMatchObject({
      status: 'error',
      error: 'download',
      version: '0.2.0'
    })
    await service.download('0.1.0')
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(1)
    await service.download('0.2.0')
    expect(updater.checkForUpdates).toHaveBeenCalledOnce()
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(2)
    updater.emit('update-downloaded', { version: '0.2.0' })
    const listener = vi.fn()
    const unsubscribe = service.subscribe(listener)
    unsubscribe()
    service.dispose()
    expect(updater.eventNames()).toEqual([])
    updater.emit('download-progress', { percent: 25 })
    expect(listener).not.toHaveBeenCalled()
  })

  it.each(['throw', 'event', 'deferred-event'] as const)(
    'recovers the application once instead of retrying in a disposed runtime (%s)',
    async (failure) => {
      const { updater, prepareRestart, restartAfterFailedInstall, service } = harness()
      await service.check()
      await service.download('0.2.0')
      updater.emit('update-downloaded', { version: '0.2.0' })
      updater.quitAndInstall.mockImplementationOnce(() => {
        const error = new Error('installer failed')
        if (failure === 'throw') throw error
        if (failure === 'event') updater.emit('error', error)
        else queueMicrotask(() => updater.emit('error', error))
      })
      await service.install('0.2.0')
      await vi.waitFor(() => expect(restartAfterFailedInstall).toHaveBeenCalledOnce())
      expect(service.getSnapshot()).toMatchObject({ status: 'error', error: 'install' })
      updater.emit('error', new Error('duplicate failure'))
      await service.install('0.2.0')
      expect(prepareRestart).toHaveBeenCalledOnce()
      expect(updater.quitAndInstall).toHaveBeenCalledOnce()
      expect(restartAfterFailedInstall).toHaveBeenCalledOnce()
    }
  )

  it('does not start the installer when an install error arrives during shutdown', async () => {
    const { updater, prepareRestart, restartAfterFailedInstall, service } = harness()
    let finish: () => void = () => undefined
    prepareRestart.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    await service.check()
    await service.download('0.2.0')
    updater.emit('update-downloaded', { version: '0.2.0' })
    const installing = service.install('0.2.0')
    updater.emit('error', new Error('installer became unavailable'))
    finish()
    await installing
    await vi.waitFor(() => expect(restartAfterFailedInstall).toHaveBeenCalledOnce())
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
  })
})
