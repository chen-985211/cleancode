import { manageWakeLock } from '../../../src/platform/electron-main/wakeLock'
it('keeps a single wake lock across concurrent work and releases exactly once', () => {
  const power = { start: vi.fn(() => 0), stop: vi.fn() }
  const lock = manageWakeLock(power)
  for (const working of [false, true, true, true, false, false]) lock.set(working)
  expect(power.start).toHaveBeenCalledExactlyOnceWith('prevent-app-suspension')
  expect(power.stop).toHaveBeenCalledExactlyOnceWith(0)
})
