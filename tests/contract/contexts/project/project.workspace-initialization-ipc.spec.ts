import { registerWorkspaceInitializationIpcHandlers } from '../../../../src/platform/electron-main/workspaceInitializationIpcHandlers'
import type { IpcMainLike } from '../../../../src/platform/ipc/registerIpcHandler'
import type { WorkspaceDefaults } from '../../../../src/contexts/project/application/dto/WorkspaceInitializationDetails'
import type { Logger } from '../../../../src/platform/logging/Logger'

describe('workspace initialization IPC', () => {
  it.each([
    '../secret',
    '/absolute',
    '.git/config',
    'nested/../secret',
    'C:/x',
    './file',
    'sub\\file'
  ])('rejects unsafe file %s', async (file) => {
    const { invoke, saveDefaults } = setup()
    const defaults = {
      agents: [],
      templates: [],
      creation: { location: 'home', base: 'local', prefix: 'feat/', files: [file] }
    }
    expect(
      await invoke('cleancode:save-workspace-defaults', { projectDirectory: '/project', defaults })
    ).toMatchObject({ ok: false })
    expect(saveDefaults).not.toHaveBeenCalled()
  })

  it('validates the full prefix list before saving the selected prefix', async () => {
    const { invoke, saveDefaults } = setup()
    for (const customPrefixes of [
      'one/',
      ['bad..'],
      ['dup/', 'dup/'],
      [1],
      [''],
      ['--bad'],
      ['x'.repeat(129)]
    ]) {
      const defaults = {
        agents: [],
        templates: [],
        creation: { location: 'home', base: 'local', prefix: '', files: [], customPrefixes }
      }
      expect(
        await invoke('cleancode:save-workspace-defaults', {
          projectDirectory: '/project',
          defaults
        })
      ).toMatchObject({ ok: false })
    }
    expect(saveDefaults).not.toHaveBeenCalled()
  })
  it('queries branches for the supplied project directory through IPC', async () => {
    const { invoke, listBaseBranches } = setup()
    await invoke('cleancode:list-workspace-base-branches', { projectDirectory: '/project' })
    expect(listBaseBranches).toHaveBeenCalledExactlyOnceWith('/project')
    expect(await invoke('cleancode:list-workspace-base-branches', {})).toMatchObject({
      ok: false,
      error: { code: 'INVALID_IPC_COMMAND' }
    })
  })
  it('passes explicit defaults and a complete workspace identity through the boundary', async () => {
    const { invoke, saveDefaults, apply } = setup()
    const defaults = {
      templates: [{ templateId: 'startup', runAfterPlacement: false, addToQuickExecution: true }],
      agents: [
        { providerId: 'provider', count: 2 },
        { providerId: 'another', count: 1 }
      ]
    }
    expect(
      await invoke('cleancode:save-workspace-defaults', { projectDirectory: '/project', defaults })
    ).toMatchObject({ ok: true, value: { defaults, removedTemplateIds: [] } })
    expect(saveDefaults).toHaveBeenCalledWith('/project', defaults)
    const command = {
      initializationId: 'request',
      projectId: 'project',
      workspaceId: 'workspace',
      positions: [{ itemId: 'item', x: 1, y: 2 }]
    }
    await invoke('cleancode:apply-workspace-initialization', command)
    expect(apply).toHaveBeenCalledWith(command)
  })
  it.each(
    [
      Array.from({ length: 6 }, (_, i) => ({
        templateId: String(i),
        runAfterPlacement: false,
        addToQuickExecution: true
      })),
      [{ templateId: 'invalid', runAfterPlacement: false, addToQuickExecution: 'yes' }]
    ].map((templates) => ({ templates }))
  )('rejects invalid quick execution preferences before saving', async ({ templates }) => {
    const { invoke, saveDefaults } = setup()
    expect(
      await invoke('cleancode:save-workspace-defaults', {
        projectDirectory: '/project',
        defaults: { templates, agents: [] }
      })
    ).toMatchObject({ ok: false, error: { code: 'WORKSPACE_DEFAULTS_INVALID' } })
    expect(saveDefaults).not.toHaveBeenCalled()
  })
  it.each([0, 1.5, 101])('rejects invalid quantities before saving (%s)', async (count) => {
    const { invoke, saveDefaults } = setup()
    expect(
      await invoke('cleancode:save-workspace-defaults', {
        projectDirectory: '/project',
        defaults: { templates: [], agents: [{ providerId: 'provider', count }] }
      })
    ).toMatchObject({ ok: false })
    expect(saveDefaults).not.toHaveBeenCalled()
  })
  it.each([
    { initializationId: 'request', projectId: 'project', positions: [] },
    {
      initializationId: 'request',
      projectId: 'project',
      workspaceId: 'workspace',
      positions: [{ itemId: 'item', x: Infinity, y: 0 }]
    },
    {
      initializationId: 'request',
      projectId: 'project',
      workspaceId: 'workspace',
      positions: [],
      retryItemId: 'item',
      skipItemId: 'item'
    },
    {
      initializationId: 'request',
      projectId: 'project',
      workspaceId: 'workspace',
      positions: [
        { itemId: 'item', x: 0, y: 0 },
        { itemId: 'item', x: 1, y: 1 }
      ]
    }
  ])(
    'rejects malformed or conflicting initialization commands before side effects',
    async (command) => {
      const { invoke, apply } = setup()
      expect(await invoke('cleancode:apply-workspace-initialization', command)).toMatchObject({
        ok: false,
        error: { code: 'INVALID_IPC_COMMAND' }
      })
      expect(apply).not.toHaveBeenCalled()
    }
  )
})

function setup() {
  const handlers = new Map<string, (event: unknown, command: unknown) => unknown>()
  const ipcMain: IpcMainLike = {
    handle: (channel, handler) => {
      handlers.set(channel, handler)
    }
  }
  const logger: Logger = { debug() {}, info() {}, warn() {}, error() {} }
  const saveDefaults = vi.fn(async (_directory: string, defaults: WorkspaceDefaults) => ({
    defaults,
    removedTemplateIds: []
  }))
  const apply = vi.fn()
  const listBaseBranches = vi.fn()
  registerWorkspaceInitializationIpcHandlers({
    ipcMain,
    logger,
    saveDefaults,
    apply,
    cancel: vi.fn(),
    listBaseBranches,
    getDefaults: vi.fn(),
    list: vi.fn(),
    begin: vi.fn()
  })
  return {
    listBaseBranches,
    saveDefaults,
    apply,
    invoke: (channel: string, command: unknown) => handlers.get(channel)!({}, command)
  }
}
