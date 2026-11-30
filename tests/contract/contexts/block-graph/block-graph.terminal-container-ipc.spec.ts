import type { BlockGraphSnapshot } from '../../../../src/contexts/block-graph/application/dto/BlockGraphSnapshot'
import {
  registerBlockGraphIpcHandlers,
  type BlockGraphIpcHandlersInput
} from '../../../../src/platform/electron-main/blockGraphIpcHandlers'
import { createIpcSenderEvent, FakeIpcMain } from '../../../support/fakeIpcMain'
import type { Logger } from '../../../../src/platform/logging/Logger'

describe('block graph terminal container IPC contract', () => {
  it('creates an empty group at one exact canvas position', async () => {
    const ipcMain = new FakeIpcMain(createIpcSenderEvent)
    const createTerminalGroup = vi.fn(async () => createGraphSnapshot())
    registerBlockGraphIpcHandlers({
      createTerminalGroup,
      ipcMain,
      logger: silentLogger
    } as unknown as BlockGraphIpcHandlersInput)
    const command = {
      name: '组合',
      position: { x: 480, y: 320 },
      projectDirectory: '/repo/app',
      workspaceId: 'main'
    }

    await expect(
      ipcMain.invoke<BlockGraphSnapshot>('cleancode:create-terminal-group', command)
    ).resolves.toEqual({ ok: true, value: createGraphSnapshot() })
    expect(createTerminalGroup).toHaveBeenCalledWith(command)

    await expect(
      ipcMain.invoke('cleancode:create-terminal-group', {
        ...command,
        memberBlockIds: ['terminal-1']
      })
    ).resolves.toMatchObject({ error: { code: 'INVALID_IPC_COMMAND' }, ok: false })
    expect(createTerminalGroup).toHaveBeenCalledTimes(1)
  })

  it('creates a terminal directly in an edited group without exposing batch membership channels', async () => {
    const ipcMain = new FakeIpcMain(createIpcSenderEvent)
    const createTerminalBlock = vi.fn(async () => createGraphSnapshot())
    registerBlockGraphIpcHandlers({
      createTerminalBlock,
      ipcMain,
      logger: silentLogger
    } as unknown as BlockGraphIpcHandlersInput)
    const command = {
      description: 'Local shell',
      name: 'Terminal',
      position: { x: 520, y: 360 },
      projectDirectory: '/repo/app',
      terminalGroupId: 'development',
      workspaceId: 'main'
    }

    await expect(
      ipcMain.invoke<BlockGraphSnapshot>('cleancode:create-terminal-block', command)
    ).resolves.toEqual({ ok: true, value: createGraphSnapshot() })
    expect(createTerminalBlock).toHaveBeenCalledWith(command)
    expect(ipcMain.hasHandler('cleancode:add-terminal-to-group')).toBe(false)
    expect(ipcMain.hasHandler('cleancode:remove-terminal-from-group')).toBe(false)
  })

  it.each(
    [null, 'development'].flatMap((target) =>
      [undefined, 'terminal', 'workflow'].map((scope) => ({ target, scope }))
    )
  )('moves the explicit $scope scope to target group $target', async ({ target, scope }) => {
    const ipcMain = new FakeIpcMain(createIpcSenderEvent)
    const moveTerminalWorkflowToGroup = vi.fn(async () => createGraphSnapshot())
    registerBlockGraphIpcHandlers({
      ipcMain,
      logger: silentLogger,
      moveTerminalWorkflowToGroup
    } as unknown as BlockGraphIpcHandlersInput)
    const command = {
      blockId: 'terminal-1',
      position: { x: 640, y: 420 },
      projectDirectory: '/repo/app',
      targetTerminalGroupId: target,
      workspaceId: 'main',
      ...(scope ? { scope } : {}),
      ...(scope === 'workflow' ? { expectedBlockIds: ['terminal-1', 'terminal-2'] } : {})
    }

    await expect(
      ipcMain.invoke<BlockGraphSnapshot>('cleancode:move-terminal-workflow-to-group', command)
    ).resolves.toEqual({ ok: true, value: createGraphSnapshot() })
    expect(moveTerminalWorkflowToGroup).toHaveBeenCalledWith(command)

    await expect(
      ipcMain.invoke('cleancode:move-terminal-workflow-to-group', {
        ...command,
        position: undefined
      })
    ).resolves.toMatchObject({ error: { code: 'INVALID_IPC_COMMAND' }, ok: false })
    await expect(
      ipcMain.invoke('cleancode:move-terminal-workflow-to-group', {
        ...command,
        expectedBlockIds: ['terminal-1', 'terminal-1']
      })
    ).resolves.toMatchObject({ ok: false, error: { code: 'INVALID_IPC_COMMAND' } })
    expect(moveTerminalWorkflowToGroup).toHaveBeenCalledTimes(1)
    await expect(
      ipcMain.invoke('cleancode:move-terminal-workflow-to-group', { ...command, scope: 'unknown' })
    ).resolves.toMatchObject({ ok: false, error: { code: 'INVALID_IPC_COMMAND' } })
  })
})

const silentLogger: Logger = {
  debug: () => undefined,
  error: () => undefined,
  info: () => undefined,
  warn: () => undefined
}

function createGraphSnapshot(): BlockGraphSnapshot {
  return {
    blocks: [],
    connections: [],
    id: 'graph-1',
    projectId: 'project-1',
    quickExecutionSlots: [
      { number: 1, target: null },
      { number: 2, target: null },
      { number: 3, target: null },
      { number: 4, target: null },
      { number: 5, target: null }
    ],
    terminalGroups: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    workspaceId: 'main'
  }
}
