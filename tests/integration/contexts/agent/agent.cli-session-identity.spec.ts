import { exec } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentLaunchArtifactScope } from '../../../../src/contexts/agent/application/services/AgentLaunchArtifactScope'
import { AgentProviderRegistry } from '../../../../src/contexts/agent/application/services/AgentProviderRegistry'
import { createBuiltinAgentProviderContributions } from '../../../../src/contexts/agent/infrastructure/providers/catalog/BuiltinAgentProviderCatalog'

const uuid = '0190d8a2-4f13-7e17-a0c1-64c303571909'
const second = '550e8400-e29b-41d4-a716-446655440000'
const registry = new AgentProviderRegistry(createBuiltinAgentProviderContributions())
let workspaceDirectory: string
let artifacts: AgentLaunchArtifactScope

beforeEach(async () => {
  workspaceDirectory = await mkdtemp(join(tmpdir(), 'cli session test-'))
  artifacts = new AgentLaunchArtifactScope()
})
afterEach(async () => {
  await artifacts.dispose()
  await rm(workspaceDirectory, { recursive: true, force: true })
})

it('uses the selected Amp CLI to allocate only a fresh private thread, and never looks up the latest one', async () => {
  const executable = join(
    workspaceDirectory,
    process.platform === 'win32' ? 'amp test.cmd' : 'amp test'
  )
  const script = join(workspaceDirectory, 'threads.cjs')
  await writeFile(
    script,
    `
    const fs = require('node:fs')
    fs.appendFileSync('invocations',JSON.stringify(process.argv.slice(2))+'\\n')
    if (!process.env.TEST_AMP_RESPONSE) process.exit(2)
    console.log(process.env.TEST_AMP_RESPONSE)
  `
  )
  await writeFile(
    executable,
    process.platform === 'win32'
      ? '@echo off\r\n"' + process.execPath + '" "%~dp0threads.cjs" %*\r\n'
      : '#!/bin/sh\nexec "' + process.execPath + '" "$(dirname "$0")/threads.cjs" "$@"\n',
    { mode: 0o700 }
  )
  const provider = registry.require('amp')
  const common = { artifacts, workspaceDirectory, onProviderSessionIdentified: vi.fn() }
  const examples = [
    {
      base: 'https://ampcode.com',
      id: uuid,
      options: ['--settings-file', 'local settings.json', '-m', 'high', '--effort=high', '--fast']
    },
    {
      base: 'http://127.0.0.1:24011',
      id: second,
      options: ['--mode=medium', '--executor', 'local']
    }
  ]
  for (const { base, id, options } of examples) {
    const ref = { kind: 'amp-session', formatVersion: 1, value: 'T-' + id }
    const profile = {
      executable,
      arguments: [...options, '--label', 't'],
      environment: { AMP_URL: base, TEST_AMP_RESPONSE: base + '/threads/' + ref.value }
    }
    const command = { ...common, launchProfile: profile }
    const fresh = await provider.launcher.createLaunchPlan(command)
    expect(fresh.providerSessionRefOnStarted).toEqual(ref)
    expect(common.onProviderSessionIdentified).not.toHaveBeenCalled()
    expect(fresh.args).toEqual([...profile.arguments, 'threads', 'continue', ref.value])
    const resumed = await provider.launcher.createLaunchPlan({
      ...command,
      providerSessionRef: ref
    })
    expect(resumed.args).toEqual(fresh.args)
    expect(resumed.providerSessionRefOnStarted).toBeUndefined()
  }
  const calls = await readFile(join(workspaceDirectory, 'invocations'), 'utf8')
  expect(
    calls
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
  ).toEqual(
    examples.map(({ options }) => [...options, 'threads', 'new', '--visibility', 'private'])
  )
  for (const response of [
    'not a thread',
    'http://ampcode.com/threads/T-' + uuid,
    'http://localhost.example/threads/T-' + uuid,
    'https://ampcode.com/threads/T-' + uuid + '?secret=discard-me',
    ''
  ]) {
    await expect(
      provider.launcher.createLaunchPlan({
        ...common,
        launchProfile: { executable, arguments: [], environment: { TEST_AMP_RESPONSE: response } }
      })
    ).rejects.toMatchObject({ code: 'AGENT_PROVIDER_UNAVAILABLE' })
  }
}, 30_000)

it('binds only the active Antigravity conversation from the per-launch title command and removes its artifacts', async () => {
  const provider = registry.require('antigravity')
  const identified = vi.fn()
  const cleared = vi.fn()
  const title = vi.fn()
  const ref = { kind: 'antigravity-session', formatVersion: 1, value: uuid }
  const plan = await provider.launcher.createLaunchPlan({
    artifacts,
    workspaceDirectory,
    providerSessionRef: ref,
    onProviderSessionIdentified: identified,
    onProviderSessionCleared: cleared,
    onConversationTitle: title
  })
  artifacts.seal()
  expect(plan.args.slice(0, 3)).toEqual(['--conversation', uuid, '--settings'])
  const settingsPath = plan.args[3]!
  const settings = JSON.parse(await readFile(settingsPath, 'utf8'))
  const publish = (data: object) =>
    new Promise<string>((resolve, reject) => {
      const child = exec(
        settings.title.command,
        { cwd: workspaceDirectory, env: { ...process.env, ...plan.env }, timeout: 5000 },
        (error, stdout) => (error ? reject(error) : resolve(stdout))
      )
      child.stdin!.end(JSON.stringify(data))
    })
  await publish({ conversation_id: '' })
  await publish({ conversation_id: '--continue' })
  expect(identified).not.toHaveBeenCalled()
  expect(cleared).not.toHaveBeenCalled()
  const next = { ...ref, value: second }
  const output = await publish({
    conversation_id: second,
    conversation_title: '检查恢复',
    cwd: '/unrelated-private-directory'
  })
  expect(output).not.toContain('/unrelated-private-directory')
  await vi.waitFor(() => expect(identified).toHaveBeenCalledWith(next))
  expect(identified.mock.calls).toEqual([[next]])
  expect(title).toHaveBeenCalledWith(next, '检查恢复')
  expect(await publish({ conversation_id: 'x'.repeat(36), conversation_title: 'Invalid' })).toBe('')
  await publish({ conversation_id: '' })
  await artifacts.dispose()
  expect(cleared).toHaveBeenCalledTimes(1)
  await expect(readFile(settingsPath)).rejects.toMatchObject({ code: 'ENOENT' })
}, 20_000)
