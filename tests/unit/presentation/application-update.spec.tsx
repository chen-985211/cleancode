import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AboutSettingsPane } from '../../../src/presentation/app-shell/app-features/settings/AboutSettingsPane'
import { ApplicationUpdateProvider } from '../../../src/presentation/app-shell/app-features/updates/ApplicationUpdateProvider'
import { ApplicationUpdateControl } from '../../../src/presentation/app-shell/app-features/updates/ApplicationUpdateControl'
import type { ApplicationUpdateSnapshot } from '../../../src/platform/ipc/applicationUpdateChannels'

function harness(initial: ApplicationUpdateSnapshot) {
  let current = initial
  const prompted = new Set<string>()
  let publish: (value: ApplicationUpdateSnapshot) => void = () => undefined
  const unsubscribe = vi.fn()
  const install = vi.fn(async () => initial)
  const get = vi.fn(async () => current)
  const check = vi.fn(async () => initial)
  const download = vi.fn(async () => current)
  const claimPrompt = vi.fn(async ({ version }: { version: string }) => {
    if (current.status !== 'ready' || current.version !== version || prompted.has(version))
      return false
    prompted.add(version)
    return true
  })
  window.cleancode = {
    getApplicationUpdate: get,
    checkApplicationUpdate: check,
    downloadApplicationUpdate: download,
    installApplicationUpdate: install,
    claimApplicationUpdatePrompt: claimPrompt,
    onApplicationUpdateChanged: (listener: typeof publish) => {
      publish = listener
      return unsubscribe
    }
  } as unknown as NonNullable<Window['cleancode']>
  return {
    publish: (value: ApplicationUpdateSnapshot) =>
      act(() => {
        current = value
        publish(value)
      }),
    install,
    check,
    download,
    claimPrompt,
    get,
    unsubscribe
  }
}

describe('application update UI', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
  })
  afterEach(() => {
    delete window.cleancode
    vi.unstubAllGlobals()
  })
  it.each([
    { status: 'idle' },
    { status: 'checking' },
    { status: 'error', error: 'check' },
    { status: 'unavailable', unavailableReason: 'unsigned' }
  ] as const)('keeps an empty sidebar slot when $status has no detected release', async (state) => {
    const api = harness({ revision: 1, status: 'available', version: '0.2.0', percent: null })
    const { container } = render(
      <ApplicationUpdateProvider>
        <ApplicationUpdateControl />
      </ApplicationUpdateProvider>
    )
    await screen.findByRole('button')
    api.publish({ revision: 2, version: null, percent: null, ...state })
    expect(container.querySelector('.application-update-footer')).toBeEmptyDOMElement()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('replaces the download icon with a capsule containing only actual progress and percentage', async () => {
    const api = harness({ revision: 1, status: 'available', version: '0.2.0', percent: null })
    const view = render(
      <ApplicationUpdateProvider>
        <ApplicationUpdateControl />
      </ApplicationUpdateProvider>
    )
    const entry = await screen.findByRole('button')
    expect(entry).toHaveAccessibleName('下载更新')
    expect(entry.querySelector('svg')).not.toBeNull()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    fireEvent.click(entry)
    expect(api.download).toHaveBeenCalledExactlyOnceWith({ version: '0.2.0' })
    expect(api.check).not.toHaveBeenCalled()
    api.publish({ revision: 2, status: 'downloading', version: '0.2.0', percent: 42.7 })
    const progress = screen.getByRole('progressbar')
    expect(progress).toHaveAttribute('aria-valuenow', '42.7')
    expect(entry.querySelector('svg')).toBeNull()
    expect(screen.getByText('42%')).toBeInTheDocument()
    expect(screen.queryByText('正在下载')).not.toBeInTheDocument()
    api.publish({ revision: 3, status: 'verifying', version: '0.2.0', percent: 100 })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    view.unmount()
    expect(api.unsubscribe).toHaveBeenCalledOnce()
  })

  it('retries the known download in place and keeps keyboard focus during the transfer', async () => {
    const api = harness({
      revision: 1,
      status: 'error',
      error: 'download',
      version: '0.2.0',
      percent: null
    })
    render(
      <ApplicationUpdateProvider>
        <ApplicationUpdateControl />
      </ApplicationUpdateProvider>
    )
    const retry = await screen.findByRole('button', { name: '更新失败，点击重试' })
    act(() => retry.focus())
    fireEvent.click(retry)
    expect(api.download).toHaveBeenCalledExactlyOnceWith({ version: '0.2.0' })
    expect(api.check).not.toHaveBeenCalled()
    api.publish({ revision: 2, status: 'downloading', version: '0.2.0', percent: 0 })
    expect(screen.getByRole('button')).toHaveFocus()
    fireEvent.click(retry)
    expect(api.download).toHaveBeenCalledOnce()
  })

  it('checks from the icon beside the About version and explains it on hover', async () => {
    const api = harness({ revision: 1, status: 'idle', version: null, percent: null })
    render(
      <ApplicationUpdateProvider>
        <AboutSettingsPane />
      </ApplicationUpdateProvider>
    )
    const check = screen.getByRole('button', { name: '检查更新' })
    await waitFor(() => expect(check).not.toHaveAttribute('aria-disabled', 'true'))
    expect(check).toHaveTextContent(/^$/)
    expect(check.querySelector('svg')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    fireEvent.pointerMove(check, { pointerType: 'mouse' })
    expect(await screen.findByRole('tooltip')).toHaveTextContent('检查更新')
    fireEvent.click(check)
    expect(api.check).toHaveBeenCalledOnce()

    api.publish({ revision: 2, status: 'checking', version: null, percent: null })
    expect(check).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(check)
    expect(api.check).toHaveBeenCalledOnce()
    api.publish({ revision: 3, status: 'idle', version: null, percent: null })
    fireEvent.click(check)
    expect(api.check).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(check).not.toHaveAttribute('aria-busy'))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('confirms only a completed manual check, including when returning to About', async ({
    onTestFinished
  }) => {
    const idle = { revision: 1, status: 'idle', version: null, percent: null } as const
    const api = harness(idle)
    const pane = (visible: boolean) => (
      <ApplicationUpdateProvider>{visible && <AboutSettingsPane />}</ApplicationUpdateProvider>
    )
    const { rerender } = render(pane(true))
    const button = () => screen.getByRole('button', { name: '检查更新' })
    await waitFor(() => expect(button()).not.toHaveAttribute('aria-disabled', 'true'))
    api.publish({ ...idle, status: 'checking', revision: 2 })
    api.publish({ ...idle, revision: 3 })
    expect(screen.queryByRole('status')).toBeNull()
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })
    fireEvent.click(button())
    fireEvent.click(button())
    expect(api.check).toHaveBeenCalledOnce()
    expect(button()).toHaveAttribute('aria-busy', 'true')
    api.publish({ ...idle, status: 'checking', revision: 4 })
    rerender(pane(false))
    api.publish({ ...idle, revision: 5 })
    rerender(pane(true))
    expect(screen.getByRole('status')).toHaveTextContent('已是最新版本')
    act(() => {
      vi.advanceTimersByTime(4000)
    })
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(button())
    api.publish({ ...idle, revision: 6, status: 'available', version: '2.0' })
    expect(screen.queryByText('已是最新版本')).toBeNull()
  })

  it('explains an unsupported build on focus without a permanent About message', async () => {
    const api = harness({
      revision: 1,
      status: 'unavailable',
      unavailableReason: 'unsigned',
      version: null,
      percent: null
    })
    render(
      <ApplicationUpdateProvider>
        <AboutSettingsPane />
      </ApplicationUpdateProvider>
    )
    const check = screen.getByRole('button', { name: '检查更新' })
    expect(screen.queryByText('此版本暂不支持应用内更新。')).not.toBeInTheDocument()
    expect(check).toHaveAttribute('aria-disabled', 'true')
    fireEvent.keyDown(document, { key: 'Tab' })
    act(() => check.focus())
    expect(await screen.findByRole('tooltip')).toHaveTextContent('此版本暂不支持应用内更新。')
    fireEvent.click(check)
    expect(api.check).not.toHaveBeenCalled()
  })

  it('recovers a deferred ready release from an About retry when the initial query fails', async () => {
    const api = harness({ revision: 7, status: 'ready', version: '0.2.0', percent: 100 })
    api.get.mockRejectedValueOnce(new Error('offline'))
    api.claimPrompt.mockResolvedValue(false)
    const { container } = render(
      <ApplicationUpdateProvider>
        <AboutSettingsPane />
        <ApplicationUpdateControl />
      </ApplicationUpdateProvider>
    )
    const check = screen.getByRole('button', { name: '检查更新' })
    await waitFor(() => expect(check).not.toHaveAttribute('aria-disabled', 'true'))
    expect(container.querySelector('.application-update-footer')).toBeEmptyDOMElement()
    fireEvent.click(check)
    expect(api.check).toHaveBeenCalledOnce()
    const restart = await screen.findByRole('button', { name: '重启并更新' })
    expect(api.claimPrompt).toHaveBeenCalledExactlyOnceWith({ version: '0.2.0' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    fireEvent.click(restart)
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  })

  it('prompts once per verified version, defers without installing, and reopens from the sidebar', async () => {
    const api = harness({ revision: 1, status: 'idle', version: null, percent: null })
    render(
      <ApplicationUpdateProvider>
        <ApplicationUpdateControl />
      </ApplicationUpdateProvider>
    )
    await waitFor(() => expect(api.get).toHaveBeenCalledOnce())
    api.publish({ revision: 2, status: 'ready', version: '0.2.0', percent: 100 })
    expect(await screen.findByRole('alertdialog', { name: '更新已就绪' })).toHaveAttribute(
      'aria-modal',
      'true'
    )
    fireEvent.click(screen.getByRole('button', { name: '稍后' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(api.install).not.toHaveBeenCalled()
    api.publish({ revision: 3, status: 'ready', version: '0.2.0', percent: 100 })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重启并更新' }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    // The dialog confirmation is distinct from the sidebar entry.
    fireEvent.click(screen.getByRole('alertdialog').querySelector('button[data-update-install]')!)
    await waitFor(() => expect(api.install).toHaveBeenCalledExactlyOnceWith({ version: '0.2.0' }))
  })

  it.each(['get', 'check'] as const)(
    'keeps the newer live snapshot when %s returns late',
    async (command) => {
      const api = harness({ revision: 1, status: 'idle', version: null, percent: null })
      let finish: (value: ApplicationUpdateSnapshot) => void = () => undefined
      api[command].mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve
          })
      )
      render(
        <ApplicationUpdateProvider>
          <AboutSettingsPane />
          <ApplicationUpdateControl />
        </ApplicationUpdateProvider>
      )
      if (command === 'check') {
        const check = screen.getByRole('button', { name: '检查更新' })
        await waitFor(() => expect(check).not.toHaveAttribute('aria-disabled', 'true'))
        fireEvent.click(check)
      }
      api.publish({ revision: 4, status: 'downloading', version: '0.2.0', percent: 75 })
      await act(async () => {
        finish({ revision: 1, status: 'idle', version: null, percent: null })
      })
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75')
    }
  )

  it('preserves deferral across renderer reconstruction and still allows manual reopening', async () => {
    const api = harness({ revision: 1, status: 'ready', version: '0.2.0', percent: 100 })
    const content = (
      <ApplicationUpdateProvider>
        <ApplicationUpdateControl />
      </ApplicationUpdateProvider>
    )
    const first = render(content)
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '稍后' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    first.unmount()
    render(content)
    await waitFor(() => expect(api.claimPrompt).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '重启并更新' }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  })

  it('grants an automatic prompt to only one mounted renderer for the same application session', async () => {
    const api = harness({ revision: 1, status: 'ready', version: '0.2.0', percent: 100 })
    render(
      <>
        <ApplicationUpdateProvider children={null} />
        <ApplicationUpdateProvider children={null} />
      </>
    )
    await waitFor(() => expect(api.claimPrompt).toHaveBeenCalledTimes(2))
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1)
  })

  it('does not let a delayed automatic prompt override a manual deferral', async () => {
    const api = harness({ revision: 1, status: 'ready', version: '0.2.0', percent: 100 })
    let finish: (value: boolean) => void = () => undefined
    api.claimPrompt.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve
        })
    )
    render(
      <ApplicationUpdateProvider>
        <ApplicationUpdateControl />
      </ApplicationUpdateProvider>
    )
    await waitFor(() => expect(api.claimPrompt).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByRole('button', { name: '重启并更新' }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '稍后' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await act(async () => {
      finish(true)
    })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
