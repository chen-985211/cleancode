import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const quick = fileURLToPath(new URL('../../../scripts/verify-quick.mjs', import.meta.url))
const unit = 'tests/unit/support/changed unit.spec.ts'
const contract = 'tests/contract/contexts/run/protocol.spec.ts'
const integration = 'tests/integration/platform/adapter.spec.ts'
const e2e = 'tests/e2e/journey.e2e.spec.ts'
const obsolete = 'tests/unit/support/obsolete.spec.ts'
const unrelated = 'tests/unit/support/unrelated.spec.ts'
let temporary: string
let repo: string
let pnpm: string
let log: string

function write(path: string, contents: string) {
  const target = join(repo, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, contents)
}

function git(...args: string[]) {
  execFileSync('git', args, {
    cwd: repo,
    env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' }
  })
}

function verify(targets: string[] = [], failCommand = '') {
  writeFileSync(log, '')
  const result = spawnSync(process.execPath, [quick, ...targets], {
    cwd: repo,
    env: { ...process.env, npm_execpath: pnpm, COMMAND_LOG: log, FAIL_COMMAND: failCommand },
    encoding: 'utf8'
  })
  const commands = readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as string[])
  return { status: result.status, output: result.stdout + result.stderr, commands }
}

describe('local quick verification', () => {
  beforeEach(() => {
    temporary = mkdtempSync(join(tmpdir(), 'cleancode-verify-quick-'))
    repo = join(temporary, 'repo')
    pnpm = join(temporary, 'pnpm.mjs')
    log = join(temporary, 'commands.jsonl')
    writeFileSync(
      pnpm,
      [
        "import { appendFileSync } from 'node:fs'",
        'const args = process.argv.slice(2)',
        "appendFileSync(process.env.COMMAND_LOG, JSON.stringify(args) + '\\n')",
        'if (args.includes(process.env.FAIL_COMMAND)) process.exitCode = 7'
      ].join('\n')
    )
    write('package.json', '{"name":"fixture","version":"1.0.0"}\n')
    for (const file of [integration, e2e, obsolete, unrelated]) write(file, '// baseline\n')
    git('init', '-q')
    git('add', '.')
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'base')
  })

  afterEach(() => rmSync(temporary, { recursive: true, force: true }))

  it('runs staged, unstaged, untracked and explicitly requested specs once in their own runners', () => {
    write(contract, '// staged\n')
    git('add', contract)
    write(unit, '// untracked\n')
    write(e2e, '// unstaged\n')
    rmSync(join(repo, obsolete))

    const result = verify([integration, join(repo, unit)])
    expect(result.status, result.output).toBe(0)
    const runs = result.commands.filter((args) => args.includes('vitest'))
    expect(runs.map((args) => args.filter((arg) => arg.endsWith('.spec.ts')))).toEqual([
      [contract],
      [unit],
      [integration],
      [e2e]
    ])
    expect(runs[0]).toContain('node')
    expect(runs[1]).toContain('vitest.unit.config.ts')
    expect(runs[2]).toContain('--maxWorkers=2')
    expect(runs[3]).toEqual(
      expect.arrayContaining(['vitest.e2e.config.ts', '--no-file-parallelism'])
    )
    expect(result.commands.flat()).toEqual(
      expect.arrayContaining(['typecheck', 'knip', 'check:harness'])
    )
  })

  it('requires a surviving target for a code change or a deleted test and rejects a mistyped target', () => {
    rmSync(join(repo, obsolete))
    write('src/feature.ts', 'export const feature = true\n')
    const missing = verify()
    expect(missing.status).not.toBe(0)
    expect(missing.output).toContain('pnpm verify:quick tests/')

    write(unit, '// new coverage\n')
    const typo = verify(['tests/unit/missing.spec.ts'])
    expect(typo.status).not.toBe(0)
    expect(typo.output).toContain('tests/unit/missing.spec.ts')
    expect(typo.commands).toEqual([])
  })

  it('stops at a failing Harness and propagates a failing targeted test', () => {
    const harnessFailure = verify([integration], 'check:harness')
    expect(harnessFailure.status).toBe(7)
    expect(harnessFailure.commands.flat()).not.toContain('vitest')

    const testFailure = verify([integration, e2e], 'vitest')
    expect(testFailure.status).toBe(7)
    expect(testFailure.commands.flat()).not.toContain(e2e)
  })

  it('accepts documentation and version-only edits while requiring a target for a script change', () => {
    write('README.md', '# Fixture\n')
    write('package.json', '{"name":"fixture","version":"1.0.1"}\n')
    const metadata = verify()
    expect(metadata.status, metadata.output).toBe(0)
    expect(metadata.commands.flat()).toContain('check:docs')
    expect(metadata.commands.flat()).not.toContain('vitest')

    write('package.json', '{"name":"fixture","version":"1.0.1","scripts":{}}\n')
    expect(verify().status).not.toBe(0)
  })
})
