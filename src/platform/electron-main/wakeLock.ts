export function manageWakeLock(power: {
  start: (type: 'prevent-app-suspension') => number
  stop: (id: number) => unknown
}) {
  let handle: number | undefined
  return {
    set(working: boolean) {
      if (working && handle === undefined) handle = power.start('prevent-app-suspension')
      if (!working && handle !== undefined) {
        power.stop(handle)
        handle = undefined
      }
    }
  }
}
