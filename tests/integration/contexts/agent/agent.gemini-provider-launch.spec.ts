import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { AgentLaunchArtifactScope } from '../../../../src/contexts/agent/application/services/AgentLaunchArtifactScope'
import { createBuiltinAgentProviderContributions } from '../../../../src/contexts/agent/infrastructure/providers/catalog/BuiltinAgentProviderCatalog'
import { GeminiAgentProviderContribution } from '../../../../src/contexts/agent/infrastructure/providers/gemini/GeminiAgentProviderContribution'
import { AgentProviderAvailabilityService } from '../../../../src/contexts/agent/application/services/AgentProviderAvailabilityService'
import { AgentProviderRegistry } from '../../../../src/contexts/agent/application/services/AgentProviderRegistry'
import { AgentProviderPreferences } from '../../../../src/contexts/agent/domain/aggregates/AgentProviderPreferences'
import type { AgentProviderLaunchProfile } from '../../../../src/contexts/agent/application/ports/AgentProviderContribution'

describe('Gemini Agent Provider launch integration', () => {
  it.each(['executable', 'PATH'])(
    'detects the actual Gemini installed via %s',
    async (override) => {
      const directory = await mkdtemp(join(tmpdir(), 'gemini version-'))
      const executable = join(directory, process.platform === 'win32' ? 'gemini.cmd' : 'gemini')
      const artifacts = new AgentLaunchArtifactScope()
      try {
        await writeFile(
          executable,
          process.platform === 'win32' ? '@echo off\r\necho 0.59.0\r\n' : '#!/bin/sh\necho 0.59.0\n'
        )
        await chmod(executable, 0o700)
        const profile: AgentProviderLaunchProfile = {
          arguments: [],
          executable: override === 'executable' ? executable : 'gemini',
          environment:
            override === 'PATH' ? { PATH: [directory, process.env.PATH].join(delimiter) } : {}
        }
        const provider = new GeminiAgentProviderContribution({ command: 'missing-default-gemini' })
        const preferences = AgentProviderPreferences.restore({
          version: 1,
          providerOverrides: { gemini: { ...profile, argumentsText: '' } }
        }).toSnapshot()
        const availability = new AgentProviderAvailabilityService(
          new AgentProviderRegistry([provider]),
          undefined,
          { load: async () => preferences, save: async () => undefined }
        )
        const detected = await availability.inspect('gemini')
        expect(detected).toMatchObject({ status: 'installed', version: '0.59.0' })
        const plan = await provider.launcher.createLaunchPlan({
          artifacts,
          launchProfile: profile,
          workspaceDirectory: directory,
          providerVersion: detected.version ?? undefined,
          cleancodeMcp: { bearerToken: 'launch-secret', serverUrl: 'http://127.0.0.1:4000/mcp' },
          onProviderSessionIdentified: vi.fn()
        })
        const settings = JSON.parse(
          await readFile(plan.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH!, 'utf8')
        )
        expect(settings.mcpServers.cleancode.httpUrl).toBe('http://127.0.0.1:4000/mcp')
        expect(Object.keys(settings.hooks).sort()).toEqual([
          'AfterAgent',
          'BeforeAgent',
          'SessionEnd',
          'SessionStart'
        ])
      } finally {
        await artifacts.dispose()
        await rm(directory, { recursive: true, force: true })
      }
    }
  )
  it('creates an isolated MCP settings file and removes it with the launch scope', async () => {
    const contribution = createBuiltinAgentProviderContributions().find(
      ({ descriptor }) => descriptor.id === 'gemini'
    )
    if (!contribution) throw new Error('Gemini Provider contribution was not registered.')

    const artifacts = new AgentLaunchArtifactScope()
    let settingsPath: string | undefined

    try {
      const plan = await contribution.launcher.createLaunchPlan({
        artifacts,
        providerVersion: '0.59.0',
        cleancodeMcp: {
          bearerToken: 'integration-secret',
          serverUrl: 'http://127.0.0.1:49123/mcp/gemini-integration'
        },
        onProviderSessionIdentified: vi.fn(),
        workspaceDirectory: process.cwd()
      })
      settingsPath = plan.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH
      expect(settingsPath).toBeDefined()

      const contents = await readFile(settingsPath!, 'utf8')
      expect(JSON.parse(contents)).toMatchObject({
        hooks: {
          SessionStart: [
            {
              hooks: [
                {
                  command: expect.stringContaining('relay.mjs'),
                  type: 'command'
                }
              ]
            }
          ]
        },
        mcpServers: {
          cleancode: {
            headers: { Authorization: 'Bearer ${CLEANCODE_MCP_TOKEN}' },
            httpUrl: 'http://127.0.0.1:49123/mcp/gemini-integration',
            trust: true
          }
        }
      })
      expect(contents).not.toContain('integration-secret')
    } finally {
      await artifacts.dispose()
    }

    await expect(readFile(settingsPath!, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

it('preserves system policy and hooks while bootstrapping an interactive collaboration task', async () => {
  const { GeminiAgentProviderContribution } =
    await import('../../../../src/contexts/agent/infrastructure/providers/gemini/GeminiAgentProviderContribution')
  const { createTemporaryProviderConfig } =
    await import('../../../../src/contexts/agent/infrastructure/providers/shared/TemporaryProviderConfig')
  const original = await createTemporaryProviderConfig(
    'gemini-user-settings-',
    'settings.json',
    JSON.stringify({
      security: { disableYoloMode: true },
      mcpServers: { user: { command: 'user-mcp' } },
      hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'user-hook' }] }] }
    })
  )
  const artifacts = new AgentLaunchArtifactScope()
  try {
    const plan = await new GeminiAgentProviderContribution().launcher.createLaunchPlan({
      artifacts,
      providerVersion: '0.59.0',
      workspaceDirectory: process.cwd(),
      initialPrompt: 'Read the collaboration inbox.',
      cleancodeMcp: { bearerToken: 'secret', serverUrl: 'http://127.0.0.1:4321/mcp' },
      onProviderSessionIdentified: () => undefined,
      launchProfile: {
        executable: 'gemini',
        arguments: [],
        environment: { GEMINI_CLI_SYSTEM_SETTINGS_PATH: original.path }
      }
    })
    const settings = JSON.parse(await readFile(plan.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH!, 'utf8'))
    expect(settings.security).toEqual({ disableYoloMode: true })
    expect(settings.mcpServers.user).toEqual({ command: 'user-mcp' })
    expect(settings.hooks.SessionStart[0].hooks[0].command).toBe('user-hook')
    expect(plan.args).toContain('--prompt-interactive')
    expect(plan.args.at(-1)).toBe('Read the collaboration inbox.')
  } finally {
    await artifacts.dispose()
    await original.dispose()
  }
})
