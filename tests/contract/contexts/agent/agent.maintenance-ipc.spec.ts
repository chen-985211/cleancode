import { registerAgentMaintenanceIpc } from '../../../../src/platform/electron-main/agentMaintenanceIpcHandlers'
import { createAgentIpcHandlersInput, FakeIpcMain } from './agentIpcContractHarness'

describe('Agent package IPC', () => {
  const ipcMain = new FakeIpcMain()
  const execute = vi.fn(() => ({ items: [], revision: 1 }))
  const trusted = {}
  const invoke = (command: unknown, event: unknown = trusted) =>
    ipcMain.invoke('cleancode:manage-agent-providers', command, event)
  registerAgentMaintenanceIpc({
    ipcMain,
    logger: createAgentIpcHandlersInput({ ipcMain }).logger,
    providerIds: ['a', 'b'],
    isTrustedSender: (event) => event === trusted,
    execute
  })
  beforeEach(() => execute.mockClear())
  it('accepts only named actions scoped to registered ids', async () => {
    for (const command of [
      { type: 'check' },
      { type: 'refresh' },
      { type: 'install', providerIds: ['a'] },
      { type: 'update', providerIds: ['a', 'b'] }
    ]) {
      expect(await invoke(command)).toMatchObject({ ok: true, value: { revision: 1 } })
      expect(execute).toHaveBeenCalledWith(command)
    }
  })
  it('rejects subframes, command overrides, unknown ids, duplicates and implicit installs', async () => {
    expect(await invoke({ type: 'check' }, {})).toMatchObject({
      ok: false,
      error: { code: 'INVALID_IPC_COMMAND' }
    })
    for (const command of [
      null,
      {},
      { type: 'check', args: [] },
      { type: 'install', providerIds: ['a'], url: 'bad' },
      { type: 'install', providerIds: ['a', 'b'] },
      { type: 'update', providerIds: ['foreign'] },
      { type: 'update', providerIds: ['a', 'a'] },
      { type: 'install', providerIds: [] },
      { type: 'run', providerIds: ['a'] }
    ]) {
      expect(await invoke(command)).toMatchObject({
        ok: false,
        error: { code: 'INVALID_IPC_COMMAND' }
      })
    }
    expect(execute).not.toHaveBeenCalled()
  })
})
