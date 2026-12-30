// @vitest-environment node
import type * as FileSystem from 'node:fs/promises'
import { mkdtemp, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { AgentProviderRegistry } from '../../../../src/contexts/agent/application/services/AgentProviderRegistry'
import { AgentSession } from '../../../../src/contexts/agent/domain/aggregates/AgentSession'
import { AgentConversationScope } from '../../../../src/contexts/agent/domain/value-objects/AgentConversationScope'
import { FileSystemAgentSessionRepository } from '../../../../src/contexts/agent/infrastructure/persistence/FileSystemAgentSessionRepository'
import { createBuiltinAgentProviderContributions } from '../../../../src/contexts/agent/infrastructure/providers/catalog/BuiltinAgentProviderCatalog'

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof FileSystem>()
  return { ...fs, rename: vi.fn(fs.rename), readFile: vi.fn(fs.readFile), stat: vi.fn(fs.stat) }
})

const registry = new AgentProviderRegistry(createBuiltinAgentProviderContributions())
const filename = 'agent-sessions.json'
let directory: string
const openStore = () => new FileSystemAgentSessionRepository(join(directory, filename), registry)
const locked = (code: string) => Object.assign(new Error('File is in use'), { code })

function conversation(agentId: string, value: string) {
  const scope = AgentConversationScope.create({
    projectId: 'project',
    workspaceId: 'main',
    agentId
  })
  const agent = AgentSession.start(scope, 'copilot')
  const ref = registry.parseSessionRef('copilot', {
    kind: 'copilot-session',
    formatVersion: 1,
    value
  })
  agent.bindProviderSession(scope, ref)
  return { scope, agent }
}

const first = conversation('first', '0190d8a2-4f13-7e17-a0c1-64c303571909')
const second = conversation('second', 'ba606cd5-78d3-4a19-a122-1dd9ece0b9a2')

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cleancode-bindings-'))
  vi.stubGlobal('process', { ...process, platform: 'win32' })
})

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  await rm(directory, { recursive: true, force: true })
})

it.each(['EPERM', 'EBUSY', 'EACCES'])(
  'keeps both concurrent Copilot bindings across a temporary Windows %s replacement lock',
  async (code) => {
    const store = openStore()
    await store.save(AgentSession.start(first.scope, 'copilot'))
    vi.mocked(rename).mockRejectedValueOnce(locked(code)).mockRejectedValueOnce(locked(code))
    const writes = await Promise.allSettled([store.save(first.agent), store.save(second.agent)])
    expect(writes.map((write) => write.status)).toEqual(['fulfilled', 'fulfilled'])
    const reopened = openStore()
    for (const { scope, agent } of [first, second]) {
      expect((await reopened.find(scope))?.toSnapshot()).toEqual(agent.toSnapshot())
    }
    expect(await readdir(directory)).toEqual([filename])
  }
)

it('recovers a temporarily locked session store without treating it as empty', async () => {
  await openStore().save(first.agent)
  vi.mocked(readFile).mockRejectedValueOnce(locked('EBUSY'))
  await openStore().save(second.agent)
  vi.mocked(stat).mockRejectedValueOnce(locked('EACCES'))
  const reopened = openStore()
  expect((await reopened.find(first.scope))?.toSnapshot()).toEqual(first.agent.toSnapshot())
  expect((await reopened.find(second.scope))?.toSnapshot()).toEqual(second.agent.toSnapshot())
})

it.each([
  ['win32', 'EPERM', 6],
  ['win32', 'ENOSPC', 1],
  ['linux', 'EBUSY', 1],
  ['darwin', 'EACCES', 1]
] as const)(
  'preserves the old history and surfaces persistent %s %s failures',
  async (platform, code, attempts) => {
    vi.stubGlobal('process', { ...process, platform })
    const store = openStore()
    await store.save(first.agent)
    vi.mocked(rename).mockClear().mockRejectedValue(locked(code))
    await expect(store.save(second.agent)).rejects.toMatchObject({ code })
    expect(rename).toHaveBeenCalledTimes(attempts)
    expect(await readdir(directory)).toEqual([filename])
    const reopened = openStore()
    expect((await reopened.find(first.scope))?.toSnapshot()).toEqual(first.agent.toSnapshot())
    expect(await reopened.find(second.scope)).toBeNull()
  }
)
