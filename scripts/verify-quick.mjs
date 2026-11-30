import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { relative, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import semver from 'semver'

const usage = 'pnpm verify:quick tests/<layer>/<target>.spec.ts [more spec files]'
const runners = {
  contract: ['--environment', 'node'],
  unit: ['--config', 'vitest.unit.config.ts'],
  integration: ['--environment', 'node', '--maxWorkers=2'],
  e2e: ['--config', 'vitest.e2e.config.ts', '--no-file-parallelism']
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}

function pnpm(...args) {
  const entry = process.env.npm_execpath
  if (!entry) throw new Error('Run this gate with ' + usage)
  const isScript = /\.[cm]?js$/i.test(entry)
  execFileSync(isScript ? process.execPath : entry, isScript ? [entry, ...args] : args, {
    stdio: 'inherit'
  })
}

// Keep long change sets within native command-line limits, including on Windows.
function runFiles(args, files) {
  let batch = []
  let length = 0
  for (const file of files) {
    if (length + file.length > 6000 && batch.length) {
      pnpm(...args, ...batch)
      batch = []
      length = 0
    }
    batch.push(file)
    length += file.length + 3
  }
  if (batch.length) pnpm(...args, ...batch)
}

function isFile(path) {
  return statSync(path, { throwIfNoEntry: false })?.isFile()
}

function selectTests(files, requested) {
  const selected = new Map()
  const root = realpathSync('.')
  const explicit = requested.map((file) => {
    if (!isFile(file)) throw new Error('Expected an existing Vitest spec: ' + file)
    return relative(root, realpathSync(file)).split(sep).join('/')
  })
  const changed = files.filter((file) => /^tests\/.*\.spec\.tsx?$/.test(file))
  for (const file of new Set([...changed, ...explicit])) {
    const match = /^tests\/(unit|contract|integration|e2e)\/.+\.spec\.(tsx?)$/.exec(file)
    if (!isFile(file) || !match || (match[1] === 'e2e' && match[2] !== 'ts')) {
      throw new Error('Expected an existing Vitest spec in a supported test layer: ' + file)
    }
    const layer = match[1]
    if (!selected.has(layer)) selected.set(layer, [])
    selected.get(layer).push(file)
  }
  return selected
}

function checkPackageVersionChange() {
  if (!isFile('package.json')) return false
  const { version: before, ...previous } = JSON.parse(git('show', 'HEAD:package.json'))
  const { version, ...current } = JSON.parse(readFileSync('package.json', 'utf8'))
  if (before === version) return false
  const parsed = semver.parse(version)
  if (
    !parsed ||
    version !== parsed.version + (parsed.build.length ? '+' + parsed.build.join('.') : '')
  ) {
    throw new Error('Invalid package.json SemVer: ' + JSON.stringify(version))
  }
  return isDeepStrictEqual(previous, current)
}

function verify(requested) {
  const status = git(
    '--no-optional-locks',
    'status',
    '--porcelain=v1',
    '--no-renames',
    '--untracked-files=all',
    '-z'
  )
  // Without rename detection, each entry is exactly "XY path" for the index and worktree.
  const changes = [
    ...new Set(
      status
        .split('\0')
        .filter(Boolean)
        .map((entry) => entry.slice(3))
    )
  ]
  const files = changes.filter(isFile)
  const selected = selectTests(files, requested)
  execFileSync('git', ['diff', '--check', 'HEAD', '--'], { stdio: 'inherit' })

  if (!changes.length && !selected.size) {
    console.log('No local changes to verify.')
    return
  }
  const versionOnly = changes.includes('package.json') && checkPackageVersionChange()
  const format = ['exec', 'prettier', '--check', '--ignore-unknown', '--']
  if (!selected.size) {
    const metadataOnly = changes.every(
      (file) => file.endsWith('.md') || (file === 'package.json' && versionOnly)
    )
    if (!metadataOnly) {
      throw new Error(
        'No targeted tests selected. Pass the existing specs that cover this change: ' + usage
      )
    }
    console.log('Documentation or version-only change. Checking metadata and formatting.')
    if (changes.some((file) => file.endsWith('.md'))) pnpm('check:docs')
    if (files.includes('package.json')) {
      console.log(
        'package.json version: ' + JSON.parse(readFileSync('package.json', 'utf8')).version
      )
    }
    runFiles(format, files)
    return
  }

  console.log('\n[1/3] Code quality')
  const toolingChanged = changes.some((file) => ['package.json', 'pnpm-lock.yaml'].includes(file))
  if (
    toolingChanged ||
    changes.some((file) => /(^|\/)(\.prettier|prettier\.config\.|\.editorconfig$)/.test(file))
  ) {
    pnpm('format:check')
  }
  runFiles(
    format,
    files.filter((file) => /\.(?:[cm]?[jt]sx?|css|html|json|md)$/i.test(file))
  )
  if (
    toolingChanged ||
    changes.some((file) => /(^|\/)(eslint\.config\.|tsconfig.*\.json$)/.test(file))
  ) {
    pnpm('lint')
  } else {
    runFiles(
      ['exec', 'eslint', '--max-warnings=0', '--no-warn-ignored', '--'],
      files.filter((file) => /\.[cm]?[jt]sx?$/i.test(file))
    )
  }
  pnpm('typecheck')
  pnpm('knip')

  console.log('\n[2/3] Project Harness')
  pnpm('check:harness')

  console.log('\n[3/3] Targeted tests')
  for (const [layer, options] of Object.entries(runners)) {
    runFiles(['exec', 'vitest', 'run', ...options, '--reporter=default'], selected.get(layer) ?? [])
  }
}

try {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === '--help') {
    console.log('Run all changed specs plus any existing specs passed by path.\n' + usage)
  } else {
    verify(args)
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = error.status || 1
}
