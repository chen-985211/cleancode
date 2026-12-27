import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { AgentProviderRegistry } from '../../../../src/contexts/agent/application/services/AgentProviderRegistry'
import { UpdateAgentProviderPreferencesUseCase } from '../../../../src/contexts/agent/application/use-cases/UpdateAgentProviderPreferencesUseCase'
import { CodexAgentProviderContribution } from '../../../../src/contexts/agent/infrastructure/providers/codex/CodexAgentProviderContribution'
import { FileSystemAgentProviderPreferencesRepository } from '../../../../src/contexts/agent/infrastructure/persistence/FileSystemAgentProviderPreferencesRepository'

describe('Agent Provider preferences persistence', () => {
  let directory = ''

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'cleancode-agent-provider-preferences-'))
  })

  afterEach(async () => {
    await rm(directory, { force: true, recursive: true })
  })

  it('keeps retired overrides inert across full and partial preference edits', async () => {
    const repository = new FileSystemAgentProviderPreferencesRepository(
      join(directory, 'prefs.json')
    )
    const registry = new AgentProviderRegistry([new CodexAgentProviderContribution()])
    const update = new UpdateAgentProviderPreferencesUseCase(repository, registry)
    const retired = { argumentsText: '--legacy', environment: {}, executable: '/opt/legacy' }
    await repository.save({
      ...(await repository.load()),
      defaultProviderId: 'retired-cli',
      disabledProviderIds: ['other-retired'],
      providerOverrides: { 'retired-cli': retired }
    })
    const current = await repository.load()
    const active = { argumentsText: '--active', environment: {} }
    await update.execute({
      disabledProviderIds: [...current.disabledProviderIds, 'codex'],
      providerOverrides: { ...current.providerOverrides, codex: active }
    })
    expect(await repository.load()).toMatchObject({
      defaultProviderId: 'retired-cli',
      disabledProviderIds: ['other-retired', 'codex'],
      providerOverrides: { 'retired-cli': retired, codex: active }
    })
    await update.execute({
      defaultProviderId: 'codex',
      disabledProviderIds: [],
      providerOverrides: {}
    })
    expect(await repository.load()).toMatchObject({
      defaultProviderId: 'codex',
      disabledProviderIds: ['other-retired'],
      providerOverrides: { 'retired-cli': retired }
    })
    for (const command of [
      { defaultProviderId: 'retired-cli' },
      { disabledProviderIds: ['unknown'] },
      { providerOverrides: { unknown: active } }
    ]) {
      await expect(update.execute(command)).rejects.toMatchObject({
        code: 'AGENT_PROVIDER_NOT_FOUND'
      })
    }
  })

  it('defaults a missing file to Yolo and atomically persists normalized settings', async () => {
    const path = join(directory, 'agent-provider-preferences.json')
    const repository = new FileSystemAgentProviderPreferencesRepository(path)

    await expect(repository.load()).resolves.toMatchObject({
      defaultCleancodeMcpEnabled: true,
      mcpToolCategories: { canvas: true, collaboration: true, todo: true },
      permissionMode: 'yolo'
    })

    await repository.save({
      defaultCleancodeMcpEnabled: false,
      mcpToolCategories: { canvas: false, collaboration: true, todo: false },
      defaultProviderId: 'codex',
      disabledProviderIds: ['opencode'],
      permissionMode: 'manual',
      providerOverrides: {
        codex: {
          argumentsText: '--model gpt-5',
          environment: { CODEX_HOME: '/tmp/codex' },
          executable: '/opt/bin/codex'
        }
      },
      version: 1
    })

    await expect(repository.load()).resolves.toEqual({
      defaultCleancodeMcpEnabled: false,
      mcpToolCategories: { canvas: false, collaboration: true, todo: false },
      defaultProviderId: 'codex',
      disabledProviderIds: ['opencode'],
      permissionMode: 'manual',
      providerOverrides: {
        codex: {
          argumentsText: '--model gpt-5',
          environment: { CODEX_HOME: '/tmp/codex' },
          executable: '/opt/bin/codex'
        }
      },
      version: 1
    })
    expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ version: 1 })
    if (process.platform !== 'win32') {
      expect((await stat(path)).mode & 0o777).toBe(0o600)
    }
  })

  it('loads legacy preferences without rewriting them and saves categories independently', async () => {
    const path = join(directory, 'legacy.json')
    const legacy = JSON.stringify({
      version: 1,
      defaultCleancodeMcpEnabled: false,
      mcpToolCategories: { canvas: false, collaboration: true }
    })
    await writeFile(path, legacy)
    const repository = new FileSystemAgentProviderPreferencesRepository(path)
    const restored = await repository.load()
    expect(restored.mcpToolCategories).toEqual({ canvas: false, collaboration: true, todo: true })
    expect(await readFile(path, 'utf8')).toBe(legacy)
    await repository.save({
      ...restored,
      mcpToolCategories: { canvas: true, collaboration: false, todo: false }
    })
    expect(await new FileSystemAgentProviderPreferencesRepository(path).load()).toMatchObject({
      defaultCleancodeMcpEnabled: false,
      mcpToolCategories: { canvas: true, collaboration: false, todo: false }
    })
  })

  it('recovers safely from malformed persisted JSON', async () => {
    const path = join(directory, 'agent-provider-preferences.json')
    await writeFile(path, '{malformed', 'utf8')
    const repository = new FileSystemAgentProviderPreferencesRepository(path)

    await expect(repository.load()).resolves.toMatchObject({
      defaultCleancodeMcpEnabled: true,
      mcpToolCategories: { canvas: true, collaboration: true, todo: true },
      permissionMode: 'yolo'
    })
  })
})
