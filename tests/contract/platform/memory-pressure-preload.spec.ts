const mocks = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: mocks.exposeInMainWorld },
  ipcRenderer: mocks,
  webUtils: {}
}))

import '../../../src/platform/electron-preload/preload'

it('forwards only validated memory signals to the renderer and removes the exact listener', () => {
  const bridge = mocks.exposeInMainWorld.mock.calls[0]?.[1] as NonNullable<Window['cleancode']>
  const listener = vi.fn()
  const off = bridge.onMemoryPressure(listener)
  const subscription = mocks.on.mock.calls.find(
    ([channel]) => channel === 'cleancode:memory-pressure'
  )![1]
  const event = { level: 'warning', memoryGiB: 16 }
  subscription({}, { ...event, unrelated: 'ignored' })
  expect(listener).toHaveBeenCalledWith(event)
  for (const bad of [
    null,
    { level: 'normal', memoryGiB: -1 },
    { level: 'other', memoryGiB: 8 },
    { level: 'normal', memoryGiB: Infinity }
  ])
    subscription({}, bad)
  expect(listener).toHaveBeenCalledTimes(1)
  off()
  expect(mocks.removeListener).toHaveBeenCalledWith('cleancode:memory-pressure', subscription)
  expect(mocks.invoke).not.toHaveBeenCalled()
})
