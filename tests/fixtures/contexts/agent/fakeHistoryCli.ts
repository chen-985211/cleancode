import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const historyProviders = [
  'openclaw',
  'copilot',
  'antigravity',
  'grok',
  'amp',
  'omp'
] as const

/** Each synthetic CLI owns its history. CleanCode only gets its launch arguments or title metadata. */
export async function installHistoryClis(directory: string) {
  const bin = join(directory, 'history-bin')
  await mkdir(bin)
  const script = join(bin, 'provider.cjs')
  await writeFile(script, program)
  const overrides: Record<
    string,
    { executable: string; argumentsText: string; environment: Record<string, string> }
  > = {}
  for (const id of historyProviders) {
    const name = id === 'antigravity' ? 'agy' : id
    const win = process.platform === 'win32'
    const executable = join(bin, win ? name + '.cmd' : name)
    const launcher = win
      ? '@echo off\r\n"' + process.execPath + '" "%~dp0provider.cjs" ' + id + ' %*\r\n'
      : '#!/bin/sh\nexec "' +
        process.execPath +
        '" "$(dirname "$0")/provider.cjs" ' +
        id +
        ' "$@"\n'
    await writeFile(executable, launcher, { mode: 0o700 })
    overrides[id] = { executable, argumentsText: '', environment: {} }
  }
  return { bin, overrides }
}

const program = String.raw`
const { randomUUID } = require('node:crypto')
const { execSync } = require('node:child_process')
const { readFileSync, writeFileSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const [id, ...args] = process.argv.slice(2)
if (args.includes('--version')) { console.log('1.0.0'); process.exit(0) }
const option = flag => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined
if (id === 'amp' && args.join(' ') === 'threads new --visibility private') {
  console.log('https://ampcode.com/threads/T-' + randomUUID())
  process.exit(0)
}
let key
if (id === 'antigravity') {
  key = option('--conversation') ?? randomUUID()
  const { title } = JSON.parse(readFileSync(option('--settings'), 'utf8'))
  execSync(title.command, { input: JSON.stringify({ conversation_id: key, conversation_title: 'Test conversation' }) })
} else if (id === 'amp' && args[0] === 'threads' && args[1] === 'continue') {
  key = args[2]
} else if (id === 'openclaw' && args[0] === 'tui') {
  key = option('--session')
} else {
  key = option('--session-id') ?? option('--resume')
}
if (!key || !/^[a-zA-Z0-9-]+$/.test(key)) process.exit(1)
const file = join(__dirname, id + '-' + key)
if (existsSync(file)) {
  if (id === 'grok' && !option('--resume')) process.exit(2)
  const previous = readFileSync(file, 'utf8')
  console.log(previous)
  writeFileSync(file + '.restored', previous)
}
const lines = require('node:readline').createInterface({ input: process.stdin, terminal: false })
lines.on('line', line => {
  if (line.startsWith('history-')) writeFileSync(file, line)
})
writeFileSync(file + '.ready', '')
`
