import { AgentSessionService } from '../../../../src/contexts/agent/application/use-cases/AgentSessionService'
import { AgentSession } from '../../../../src/contexts/agent/domain/aggregates/AgentSession'
import type { AgentSessionRepository } from '../../../../src/contexts/agent/application/ports/AgentSessionRepository'
import type { AgentMcpServerPort } from '../../../../src/contexts/agent/application/ports/AgentMcpServerPort'
import type { AgentToolExecutionOperations } from '../../../../src/contexts/agent/application/use-cases/AgentToolApprovalCoordinator'
import {
  RecordingAgentProviderRegistry,
  RecordingAgentTerminalRuntime
} from '../../../fixtures/agentTerminalRuntime'

const worktree = '/repo/worktree'
const childProject = `${worktree}/packages/app`

describe('Agent directory archive protection', () => {
  it.each([0, 1])(
    'releases a foreground-only directory after exit %s while preserving its restore target',
    async (exitCode) => {
      const home = '/repo/main'
      const { service, providers, runtime } = createHarness()
      let lease: Awaited<ReturnType<AgentSessionService['suspendWorkspaceDirectory']>> | undefined
      try {
        await attach(service, home)
        await providers.launchCommands[0]!.onExecutionDirectoryChanged!(worktree)
        await expect(service.suspendWorkspaceDirectory(worktree)).rejects.toMatchObject({
          code: 'WORKSPACE_DIRECTORY_IN_USE'
        })
        runtime.launches[0]!.onExit({ generation: 1, launchId: 'launch-1', exitCode })
        const exited = await attach(service, home)
        expect(exited.runtime.executionDirectory).toBe(worktree)
        expect(exited.runtime.launch.status).toBe('exited')
        expect(exited.runtime.terminal.status).toBe('running')

        lease = await service.suspendWorkspaceDirectory(worktree)
        expect(lease.wasSuspended).toBe(false)
        const blockedRetry = await attach(service, home, { restartMode: 'retry' })
        expect(blockedRetry.runtime.launch.status).toBe('failed')
        expect(blockedRetry.runtime.executionDirectory).toBe(worktree)
        expect(runtime.launches).toHaveLength(1)
        lease.release()
        // A failed restore attempt also cannot turn a historical directory into live occupancy.
        lease = await service.suspendWorkspaceDirectory(worktree)
        lease.release()

        const resumed = await attach(service, home, { restartMode: 'retry' })
        expect(resumed.runtime.launch.status).toBe('running')
        expect(runtime.launches[1]!.plan.workingDirectory).toBe(worktree)
        expect(runtime.opens).toHaveLength(1)
        expect(runtime.stops).toEqual([])
      } finally {
        lease?.release()
        await service.disposeAll()
      }
    }
  )

  it.each([
    { restartMode: 'new', reportedDirectory: null },
    { restartMode: 'new', reportedDirectory: worktree },
    { restartMode: 'retry', reportedDirectory: null },
    { restartMode: 'retry', reportedDirectory: worktree }
  ] as const)(
    'pins $restartMode to its target even if the retained shell has changed cwd: $reportedDirectory',
    async ({ restartMode, reportedDirectory }) => {
      const home = '/repo/main'
      const { service, providers, runtime } = createHarness()
      try {
        await attach(service, home)
        if (reportedDirectory)
          await providers.launchCommands[0]!.onExecutionDirectoryChanged!(reportedDirectory)
        runtime.launches[0]!.onExit({ generation: 1, launchId: 'launch-1', exitCode: 0 })
        const next = await attach(service, home, { restartMode })
        const target = restartMode === 'new' ? home : (reportedDirectory ?? home)
        expect(next.runtime.launch.status).toBe('running')
        // An explicit target prevents inheritance of any user-selected shell cwd.
        expect(runtime.launches[1]!.plan.workingDirectory).toBe(target)
        expect(providers.launchCommands[1]!.workspaceDirectory).toBe(target)
        expect(next.runtime.executionDirectory).toBe(
          restartMode === 'new' ? undefined : (reportedDirectory ?? undefined)
        )
        expect(runtime.opens).toHaveLength(1)
        expect(runtime.stops).toEqual([])
      } finally {
        await service.disposeAll()
      }
    }
  )

  it.each(['terminal', 'foreground'] as const)(
    'keeps the restore directory protected during %s startup',
    async (phase) => {
      const { service, providers, runtime } = createHarness(undefined, async (scope) => {
        const saved = AgentSession.start(scope, 'codex')
        saved.setExecutionDirectory(worktree)
        return saved
      })
      const entered = createGate()
      const gate = createGate()
      if (phase === 'terminal') {
        const open = runtime.open.bind(runtime)
        vi.spyOn(runtime, 'open').mockImplementation(async (command) => {
          entered.release()
          await gate.promise
          return open(command)
        })
      } else {
        await attach(service, '/repo/main')
        await providers.launchCommands[0]!.onExecutionDirectoryChanged!(worktree)
        runtime.launches[0]!.onExit({ generation: 1, launchId: 'launch-1', exitCode: 0 })
        const createPlan = providers.contribution.launcher.createLaunchPlan
        vi.spyOn(providers.contribution.launcher, 'createLaunchPlan').mockImplementation(
          async (command) => {
            entered.release()
            await gate.promise
            return createPlan(command)
          }
        )
      }
      const pending = attach(service, '/repo/main', {
        persisted: phase === 'terminal',
        restartMode: phase === 'foreground' ? 'retry' : undefined
      })
      try {
        await entered.promise
        await expect(service.suspendWorkspaceDirectory(worktree)).rejects.toMatchObject({
          code: 'WORKSPACE_DIRECTORY_IN_USE'
        })
        expect(runtime.stops).toEqual([])
      } finally {
        gate.release()
        await pending
        await service.disposeAll()
      }
    }
  )

  it.each([
    { home: childProject, blocked: true },
    { home: `${worktree}-sibling`, blocked: false }
  ])(
    'checks the home directory when a retained shell starts a new conversation: $home',
    async ({ home, blocked }) => {
      const { service, runtime } = createHarness(undefined, async (scope) => {
        const saved = AgentSession.start(scope, 'codex')
        saved.setExecutionDirectory('/repo/other-worktree')
        return saved
      })
      let lease: Awaited<ReturnType<AgentSessionService['suspendWorkspaceDirectory']>> | undefined
      try {
        await attach(service, home, { persisted: true })
        expect(runtime.opens[0]!.workingDirectory).toBe('/repo/other-worktree')
        runtime.launches[0]!.onExit({ generation: 1, launchId: 'launch-1', exitCode: 0 })
        lease = await service.suspendWorkspaceDirectory(worktree)
        expect(lease.wasSuspended).toBe(false)
        const next = await attach(service, home, { persisted: true, restartMode: 'new' })
        expect(next.runtime.executionDirectory).toBeUndefined()
        expect(next.runtime.launch.status).toBe(blocked ? 'failed' : 'running')
        expect(runtime.launches).toHaveLength(blocked ? 1 : 2)
        if (blocked) {
          const retry = await attach(service, home, { persisted: true, restartMode: 'retry' })
          expect(retry.runtime.launch.status).toBe('failed')
          expect(runtime.launches).toHaveLength(1)
          lease.release()
          const released = await attach(service, home, { persisted: true, restartMode: 'retry' })
          expect(released.runtime.launch.status).toBe('running')
          expect(released.runtime.executionDirectory).toBeUndefined()
          expect(runtime.launches).toHaveLength(2)
        }
        expect(runtime.launches[1]!.plan.workingDirectory).toBe(home)
        expect(runtime.opens).toHaveLength(1)
        expect(runtime.stops).toEqual([])
      } finally {
        lease?.release()
        await service.disposeAll()
      }
    }
  )

  it('finishes reciprocal workspace disposal while both directory protections remain held', async () => {
    const { service } = createHarness()
    const directories = ['/repo/a', '/repo/b']
    const protections = await Promise.all(
      directories.map((dir) => service.suspendWorkspaceDirectory(dir))
    )
    const disposed: Awaited<ReturnType<AgentSessionService['disposeSession']>>[] = []
    const pending = Promise.all(
      directories.map(async (projectDirectory) => {
        const lease = await service.disposeSession({ projectDirectory, workspaceId: 'linked-peer' })
        disposed.push(lease)
      })
    )
    try {
      await vi.waitFor(() => expect(disposed).toHaveLength(2))
      for (const dir of directories) {
        await expect(attach(service, dir)).rejects.toMatchObject({
          code: 'AGENT_SESSION_NOT_FOUND'
        })
      }
    } finally {
      protections.forEach((lease) => lease.release())
      await pending
      disposed.forEach((lease) => lease.release())
      await service.disposeAll()
    }
  })

  it.each(['report-home', 'new-conversation', 'foreground-exit'] as const)(
    'protects a restored shell after the foreground Agent leaves via %s',
    async (transition) => {
      const home = '/repo/main'
      const { service, providers, runtime } = createHarness(undefined, async (scope) => {
        const saved = AgentSession.start(scope, 'codex')
        saved.setExecutionDirectory(worktree)
        return saved
      })
      try {
        await attach(service, home, { persisted: true })
        expect(runtime.opens[0]!.workingDirectory).toBe(worktree)
        if (transition === 'report-home') {
          await providers.launchCommands[0]!.onExecutionDirectoryChanged!(home)
        } else {
          runtime.launches[0]!.onExit({ generation: 1, launchId: 'launch-1', exitCode: 0 })
          if (transition === 'new-conversation') {
            await attach(service, home, { persisted: true, restartMode: 'new' })
            expect(runtime.launches[1]!.plan.workingDirectory).toBe(home)
          }
        }
        expect(runtime.opens).toHaveLength(1)
        await expect(service.suspendWorkspaceDirectory(worktree)).rejects.toMatchObject({
          code: 'WORKSPACE_DIRECTORY_IN_USE'
        })
        expect(runtime.stops).toEqual([])
        runtime.opens[0]!.onTerminalExit(0)
        const lease = await service.suspendWorkspaceDirectory(worktree)
        lease.release()
      } finally {
        await service.disposeAll()
      }
    }
  )

  it.each([
    { home: childProject, reportedDirectory: null, blocked: true },
    { home: childProject, reportedDirectory: `${childProject}/src`, blocked: true },
    { home: `${worktree}-sibling`, reportedDirectory: null, blocked: false },
    { home: worktree, reportedDirectory: null, blocked: false }
  ])(
    'matches the actual suspension scope: $home / $reportedDirectory',
    async ({ home, reportedDirectory, blocked }) => {
      const { service, providers, runtime } = createHarness()
      let lease: Awaited<ReturnType<AgentSessionService['suspendWorkspaceDirectory']>> | undefined
      try {
        const session = await attach(service, home)
        if (reportedDirectory)
          await providers.launchCommands[0]!.onExecutionDirectoryChanged!(reportedDirectory)
        if (blocked) {
          await expect(service.suspendWorkspaceDirectory(worktree)).rejects.toMatchObject({
            code: 'WORKSPACE_DIRECTORY_IN_USE'
          })
          expect(runtime.stops).toEqual([])
        } else {
          lease = await service.suspendWorkspaceDirectory(worktree)
          expect(lease.wasSuspended).toBe(home === worktree)
          expect(runtime.stops).toEqual(home === worktree ? [session.sessionId] : [])
        }
      } finally {
        lease?.release()
        await service.disposeAll()
      }
    }
  )

  it('rejects a fresh child-project terminal while the parent directory lease is held', async () => {
    const { service, runtime } = createHarness()
    const lease = await service.suspendWorkspaceDirectory(worktree)
    try {
      const refused = await attach(service, childProject)
      expect(refused.runtime.terminal.status).toBe('failed')
      expect(runtime.opens).toEqual([])
      lease.release()
      expect((await attach(service, childProject)).runtime.terminal.status).toBe('running')
      expect(runtime.opens).toHaveLength(1)
    } finally {
      lease.release()
      await service.disposeAll()
    }
  })

  it('blocks a child-project attach whose definition lookup was already in flight', async () => {
    const started = createGate()
    const lookup = createGate()
    const { service, runtime } = createHarness(async () => {
      started.release()
      await lookup.promise
      return null
    })
    let lease: Awaited<ReturnType<AgentSessionService['suspendWorkspaceDirectory']>> | undefined
    try {
      const pending = attach(service, childProject)
      await started.promise
      lease = await service.suspendWorkspaceDirectory(worktree)
      lookup.release()
      expect((await pending).runtime.terminal.status).toBe('failed')
      expect(runtime.opens).toEqual([])
    } finally {
      lookup.release()
      lease?.release()
      await service.disposeAll()
    }
  })
})

function createHarness(
  findAgent: AgentSessionRepository['findAgent'] = async () => null,
  find: AgentSessionRepository['find'] = async () => null
) {
  const repository: AgentSessionRepository = {
    find,
    findAgent,
    findWorkspace: async () => [],
    save: async () => undefined,
    delete: async () => undefined,
    deleteAgent: async () => undefined,
    deleteProject: async () => undefined
  }
  const mcp: AgentMcpServerPort = {
    registerSession: async () => ({
      updateConfiguration: vi.fn(),
      bearerToken: 'fixture',
      url: 'http://127.0.0.1/fixture',
      dispose: () => undefined
    }),
    dispose: () => undefined
  }
  const tools: AgentToolExecutionOperations = {
    cancel: async () => {
      throw new Error('No tool calls in directory guard tests.')
    },
    execute: async () => {
      throw new Error('No tool calls in directory guard tests.')
    }
  }
  const runtime = new RecordingAgentTerminalRuntime()
  const providers = new RecordingAgentProviderRegistry()
  return {
    runtime,
    providers,
    service: new AgentSessionService(
      runtime,
      mcp,
      tools,
      repository,
      providers,
      'codex',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        resolve: async ({ executionDirectory }) => executionDirectory
      }
    )
  }
}

function attach(
  service: AgentSessionService,
  home: string,
  options?: { persisted?: boolean; restartMode?: 'new' | 'retry' }
) {
  return service.attach({
    agentId: 'agent-1',
    projectId: home,
    projectDirectory: home,
    workspaceId: 'default',
    workspaceDirectory: home,
    persistenceMode: options?.persisted ? undefined : 'ephemeral',
    restartMode: options?.restartMode,
    terminalSourceTheme: 'dark',
    onGraphUpdated: () => undefined,
    onToolApprovalRequested: () => undefined
  })
}

function createGate() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, release }
}
