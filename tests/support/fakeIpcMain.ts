import type { IpcInvokeResult, IpcMainLike } from '../../src/platform/ipc/registerIpcHandler'

type Handler = Parameters<IpcMainLike['handle']>[1]

export class FakeIpcMain implements IpcMainLike {
  private readonly handlers = new Map<string, Handler>()

  constructor(private readonly createEvent: () => unknown = () => ({})) {}

  handle(channel: string, handler: Handler): void {
    this.handlers.set(channel, handler)
  }

  hasHandler(channel: string): boolean {
    return this.handlers.has(channel)
  }

  invoke<TResult>(
    channel: string,
    command?: unknown,
    event = this.createEvent()
  ): Promise<IpcInvokeResult<TResult>> {
    const handler = this.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler(event, command) as Promise<IpcInvokeResult<TResult>>
  }
}

export function createIpcSenderEvent() {
  return { sender: { isDestroyed: () => false, send: vi.fn() } }
}
