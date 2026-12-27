// @vitest-environment node
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

import { NodeAgentPackages } from '../../../../src/contexts/agent/infrastructure/providers/maintenance/NodeAgentPackages'
import { runPackageProcess } from '../../../../src/contexts/agent/infrastructure/providers/maintenance/runPackageProcess'
import { findExecutableOnPath } from '../../../../src/contexts/agent/infrastructure/providers/shared/NodeAgentProviderCommandDetector'

const signal = new AbortController().signal

describe('Agent executable resolution in an isolated PATH', () => {
  let home: string
  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'agent bin-'))
  })
  afterEach(async () => {
    await rm(home, { recursive: true, force: true })
  })

  it.each([
    { file: 'npm', expected: 'npm.cmd' },
    { file: 'npm.cmd', expected: 'npm.cmd' },
    { file: 'only-posix', expected: null },
    { file: 'directory', expected: null }
  ])('resolves $file using runnable Windows files only', async ({ file, expected }) => {
    await writeFile(join(home, 'npm'), '#!/bin/sh')
    await writeFile(join(home, 'npm.cmd'), '@echo off')
    await writeFile(join(home, 'only-posix'), '#!/bin/sh')
    await mkdir(join(home, 'directory.exe'))
    expect(await findExecutableOnPath(file, { PATH: home }, 'win32')).toBe(
      expected ? join(home, expected) : null
    )
  })

  it('honors quoted Windows Path entries and extension order', async () => {
    await writeFile(join(home, 'npm.exe'), '')
    await writeFile(join(home, 'npm.cmd'), '')
    const env = { Path: '"' + home + '"', PathExt: '.CMD;.EXE' }
    expect(await findExecutableOnPath('npm', env, 'win32')).toBe(join(home, 'npm.cmd'))
  })

  it('recognizes a native Windows executable but does not adopt a custom wrapper beside it', async () => {
    const bin = join(home, '.local', 'bin')
    await mkdir(bin, { recursive: true })
    const api = new NodeAgentPackages({ home, environment: { PATH: bin }, platform: 'win32' })
    const target = { id: 'claude-code', executable: 'claude' }
    await writeFile(join(bin, 'claude.cmd'), '@echo off')
    expect((await api.local(target, true, '1.0.0', signal)).source).toBe('manual')
    const file = join(bin, 'claude.exe')
    await writeFile(file, 'fixture')
    expect(await api.local(target, true, '1.0.0', signal)).toMatchObject({
      source: 'native',
      location: file
    })
  })

  it('ignores a directory named after a package manager', async () => {
    await mkdir(join(home, 'npm'))
    const api = new NodeAgentPackages({ home, environment: { PATH: home } })
    const target = { id: 'copilot', executable: 'copilot' }
    expect((await api.local(target, false, null, signal)).source).toBe('manual')
  })

  it.skipIf(process.platform !== 'win32')(
    'installs through the Windows npm command shim',
    async () => {
      await writeFile(join(home, 'npm'), '#!/bin/sh\nexit 1')
      await writeFile(join(home, 'npm.cmd'), '@echo off\r\n>args echo %*\r\n')
      const system = join(process.env.SystemRoot!, 'System32')
      const Path = ['"' + home + '"', system, join(system, 'WindowsPowerShell', 'v1.0')].join(
        delimiter
      )
      const environment = { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, Path }
      const api = new NodeAgentPackages({ home, environment })
      const target = { id: 'copilot', executable: 'copilot' }
      const local = await api.local(target, false, null, signal)
      expect(local.source).toBe('npm')
      await api.apply(target.id, local, 'install', signal)
      expect((await readFile(join(home, 'args'), 'utf8')).trim()).toBe(
        'install --global --no-fund --no-audit --engine-strict @github/copilot@latest'
      )
    }
  )
})

describe.skipIf(process.platform === 'win32')(
  'Agent packages with isolated executable fixtures',
  () => {
    let home: string
    let bin: string
    let api: NodeAgentPackages
    const fetchText = vi.fn<(url: string) => Promise<string>>(async () => '{}')
    async function fake(file: string, body: string) {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, '#!' + process.execPath + '\n' + body, { mode: 0o755 })
    }
    const record = "require('node:fs').writeFileSync('args',JSON.stringify(process.argv.slice(2)))"
    const args = async () => JSON.parse(await readFile(join(home, 'args'), 'utf8'))
    beforeEach(async () => {
      home = await mkdtemp(join(tmpdir(), 'agent-test-'))
      bin = join(home, '.local', 'bin')
      await mkdir(bin, { recursive: true })
      fetchText.mockReset()
      api = new NodeAgentPackages({ home, environment: { PATH: bin }, fetchText })
    })
    afterEach(async () => {
      await rm(home, { recursive: true, force: true })
    })
    it('runs an explicit npm install with a fixed package id and without a shell', async () => {
      await fake(join(bin, 'npm'), record)
      const local = await api.local({ id: 'copilot', executable: 'copilot' }, false, null, signal)
      expect(local.source).toBe('npm')
      expect(fetchText).not.toHaveBeenCalled()
      await api.apply('copilot', local, 'install', signal)
      expect(await args()).toEqual([
        'install',
        '--global',
        '--no-fund',
        '--no-audit',
        '--engine-strict',
        '@github/copilot@latest'
      ])
      await expect(api.apply('malformed', local, 'install', signal)).rejects.toThrow()
    })
    it('reads Hermes metadata only for the matching Python wrapper, without starting the CLI', async () => {
      const root = join(home, '.hermes', 'hermes-agent')
      const entry = join(root, 'venv', 'bin', 'hermes')
      await mkdir(join(root, 'hermes_cli'), { recursive: true })
      await writeFile(
        join(root, 'hermes_cli', '__init__.py'),
        '__version__ = "0.18.2"\nraise RuntimeError()\n'
      )
      await fake(entry, record)
      const launcher = join(bin, 'hermes')
      const target = { id: 'hermes', executable: 'hermes' }
      await writeFile(launcher, '#!/bin/sh\nexec "' + entry + '" "$@"\n', { mode: 0o755 })
      expect(await api.local(target, true, null, signal)).toMatchObject({
        source: 'native',
        version: '0.18.2'
      })
      await expect(readFile(join(home, 'args'))).rejects.toMatchObject({ code: 'ENOENT' })
      await fake(launcher, "console.log('Hermes Agent v1.2.3 (build)')")
      expect((await api.local(target, true, null, signal)).version).toBe('1.2.3')
    })
    it('reads a matching npm manifest before starting a CLI and ignores unrelated metadata', async () => {
      const root = join(home, 'lib', 'node_modules', '@earendil-works', 'pi-coding-agent')
      const cli = join(root, 'dist', 'cli.js')
      const target = { id: 'pi', executable: 'pi' }
      await fake(cli, "console.log('0.85.0');" + record)
      await fake(join(bin, 'npm'), 'process.exit(1)')
      await symlink(cli, join(bin, 'pi'))
      const manifest = join(root, 'package.json')
      await writeFile(
        manifest,
        JSON.stringify({ name: '@earendil-works/pi-coding-agent', version: '1.12.0' })
      )
      expect((await api.local(target, true, null, signal)).version).toBe('1.12.0')
      await expect(readFile(join(home, 'args'))).rejects.toMatchObject({ code: 'ENOENT' })
      await writeFile(manifest, JSON.stringify({ name: 'unrelated', version: '1.12.0' }))
      expect((await api.local(target, true, null, signal)).version).toBe('0.85.0')
    })
    it('requires the same npm global root before an update', async () => {
      const root = join(home, 'lib/node_modules')
      const cli = join(root, 'openclaw/openclaw.mjs')
      await fake(cli, "console.log('OpenClaw 2.1.0')")
      await symlink(cli, join(bin, 'openclaw'))
      const npm = join(bin, 'npm')
      await fake(npm, "console.log('/other/root')")
      const local = await api.local({ id: 'openclaw', executable: 'openclaw' }, true, null, signal)
      expect(local).toMatchObject({ source: 'npm', version: '2.1.0' })
      await expect(api.apply('openclaw', local, 'update', signal)).rejects.toMatchObject({
        reason: 'runtime'
      })
      await fake(
        npm,
        "if(process.argv[2]==='root')console.log(" + JSON.stringify(root) + ');else ' + record
      )
      await api.apply('openclaw', local, 'update', signal)
      expect(await args()).toContain('openclaw@latest')
    })
    it('prefers the installed Homebrew formula over npm and uses its release metadata', async () => {
      const cli = join(home, 'Cellar/opencode/1.18.21/bin/opencode')
      await fake(cli, record)
      await symlink(cli, join(bin, 'opencode'))
      await fake(
        join(bin, 'brew'),
        "if(process.argv[2]==='--cellar')console.log(" +
          JSON.stringify(join(home, 'Cellar/opencode')) +
          ');else ' +
          record
      )
      await fake(join(bin, 'npm'), 'process.exit(1)')
      const local = await api.local(
        { id: 'opencode', executable: 'opencode' },
        true,
        '1.18.21',
        signal
      )
      expect(local.source).toBe('brew')
      fetchText.mockResolvedValueOnce('{"versions":{"stable":"2.5.1"}}')
      expect(await api.latest('opencode', local.source, signal)).toBe('2.5.1')
      expect(fetchText.mock.calls[0]?.[0]).toBe(
        'https://formulae.brew.sh/api/formula/opencode.json'
      )
      await api.apply('opencode', local, 'update', signal)
      expect(await args()).toEqual(['upgrade', '--formula', 'opencode'])
    })
    it('recognizes standalone tools and declines unknown links and shadowing an existing executable', async () => {
      const cli = join(bin, 'agy')
      await fake(cli, "if(process.argv[2]==='--version')console.log('1.2.3');else " + record)
      const target = { id: 'antigravity', executable: 'agy' }
      const local = await api.local(target, true, null, signal)
      expect(local).toMatchObject({ source: 'native', version: '1.2.3' })
      await api.apply(target.id, local, 'update', signal)
      expect(await args()).toEqual(['update'])
      const unrelated = join(home, 'other')
      await fake(unrelated, 'process.exit(1)')
      await symlink(unrelated, join(bin, 'codex'))
      const codex = { id: 'codex', executable: 'codex' }
      expect((await api.local(codex, true, '2.0.0', signal)).source).toBe('manual')
      expect((await api.local(codex, false, null, signal)).source).toBe('manual')
    })
    it('rejects invalid vendor downloads before invoking the installer', async () => {
      fetchText.mockResolvedValueOnce('<html>not an installer</html>')
      await expect(
        api.apply('hermes', { source: 'native', version: null }, 'install', signal)
      ).rejects.toMatchObject({ reason: 'network' })
      expect(fetchText.mock.calls[0]?.[0]).toBe('https://hermesagent.com/install.sh')
    })
    it('executes only the fixture installer after an explicit request', async () => {
      const target = { id: 'omp', executable: 'omp' }
      const local = await api.local(target, false, null, signal)
      expect(local.source).toBe('native')
      expect(fetchText).not.toHaveBeenCalled()
      fetchText.mockResolvedValueOnce('#!/bin/sh\nprintf ok > installed\n')
      await api.apply('omp', local, 'install', signal)
      expect(await readFile(join(home, 'installed'), 'utf8')).toBe('ok')
    })
    it('times out and never exposes process diagnostics', async () => {
      const processOptions = { cwd: home, environment: { PATH: bin }, signal }
      await expect(
        runPackageProcess(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
          ...processOptions,
          timeout: 80
        })
      ).rejects.toMatchObject({ reason: 'timeout' })
      await expect(
        runPackageProcess(
          process.execPath,
          ['-e', "console.error('EACCES secret');process.exit(1)"],
          { ...processOptions, timeout: 3000 }
        )
      ).rejects.toMatchObject({ reason: 'permission', message: 'permission' })
    })
  }
)

it('reads the Hermes release tag without following redirects or trusting another repository', async () => {
  const releases = 'https://github.com/NousResearch/hermes-agent/releases/'
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: releases + 'tag/v1.1.1' } })
    )
    .mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'https://github.com/another/project/releases/tag/v2.0.0' }
      })
    )
  try {
    const api = new NodeAgentPackages()
    expect(await api.latest('hermes', 'native', signal)).toBe('1.1.1')
    expect(request).toHaveBeenCalledWith(
      releases + 'latest',
      expect.objectContaining({ method: 'HEAD', redirect: 'manual' })
    )
    expect(await api.latest('hermes', 'native', signal)).toBeNull()
    expect(request).toHaveBeenCalledTimes(2)
  } finally {
    request.mockRestore()
  }
})
