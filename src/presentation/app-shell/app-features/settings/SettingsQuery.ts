import { useEffect, useSyncExternalStore } from 'react'

interface ReadState<T> {
  data?: T
  error?: unknown
  status: 'loading' | 'ready' | 'error'
}

/** A read scoped to its owner. Refreshes keep the last confirmed value. */
export class SettingsQuery<T> {
  protected state: ReadState<T> = { status: 'loading' }
  private readonly listeners = new Set<() => void>()
  private reading = false
  private validUntil = 0
  private generation = 0

  constructor(private readonly read: () => Promise<T>) {}

  readonly snapshot = () => this.state
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  protected publish(patch: Partial<ReadState<T>>) {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  invalidate(clear = false) {
    this.validUntil = 0
    if (!clear) return
    this.cancel()
    this.publish({ status: 'loading', data: undefined, error: undefined })
  }

  protected cancel() {
    ++this.generation
    this.reading = false
  }

  protected patch(change: Partial<T>) {
    if (this.state.data) this.publish({ ...this.state, data: { ...this.state.data, ...change } })
  }

  async load(force = false) {
    if (this.reading || (!force && Date.now() < this.validUntil)) return
    this.reading = true
    const generation = ++this.generation
    try {
      const data = await this.read()
      if (generation !== this.generation) return
      this.validUntil = Date.now() + 60_000
      this.publish({ data, status: 'ready', error: undefined })
    } catch (error) {
      if (generation !== this.generation) return
      this.invalidate()
      this.publish({ data: this.state.data, status: 'error', error })
    } finally {
      if (generation === this.generation) this.reading = false
    }
  }
}

export function useSettingsQuery<T>(query: SettingsQuery<T>, active = true) {
  const state = useSyncExternalStore(query.subscribe, query.snapshot)
  useEffect(() => {
    if (active) void query.load()
  }, [query, active])
  return state
}
