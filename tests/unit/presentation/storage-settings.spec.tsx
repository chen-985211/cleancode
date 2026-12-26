import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { StorageSettingsPane } from '../../../src/presentation/app-shell/app-features/settings/StorageSettingsPane'
afterEach(() => vi.unstubAllGlobals())
it('shows sizes, allows cancelling and refreshes after clearing only the cache', async () => {
  const clear = vi.fn(async () => 0)
  const info = vi.fn(async () => ({ directory: '/state', cache: 4096 }))
  const usage = vi.fn(async () => [{ name: 'example / main', bytes: 1024, partial: true }])
  vi.stubGlobal('cleancode', {
    storage: { info, usage, clear },
    preferences: { read: async () => ({ retention: 'keep' }) }
  })
  render(<StorageSettingsPane />)
  expect(await screen.findByText('/state')).toBeVisible()
  expect(screen.getByText('4 KiB')).toBeVisible()
  fireEvent.click(screen.getByText('计算占用空间'))
  expect(await screen.findByText('example / main')).toBeVisible()
  expect(screen.getByText(/部分文件/)).toBeVisible()
  fireEvent.click(screen.getByText('清理缓存'))
  fireEvent.click(screen.getByText('取消'))
  expect(clear).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('清理缓存'))
  fireEvent.click(screen.getByText('确认清理'))
  await waitFor(() => expect(screen.getByText('0 B')).toBeVisible())
  expect(clear).toHaveBeenCalledTimes(1)
})
