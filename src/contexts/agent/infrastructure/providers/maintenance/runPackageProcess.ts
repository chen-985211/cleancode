import { spawn } from 'node:child_process'
import { AgentPackageFailure } from '../../../application/ports/AgentPackages'
import { createAgentProviderCliProcessInvocation } from '../shared/NodeAgentProviderCliDetector'

interface PackageProcessOptions {
  readonly cwd: string
  readonly environment: NodeJS.ProcessEnv
  readonly signal: AbortSignal
  readonly timeout: number
  readonly input?: string
}

function failure(output: string) {
  if (/EACCES|EPERM|permission denied|not writable/i.test(output))
    return new AgentPackageFailure('permission')
  if (/ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|network|unable to download/i.test(output))
    return new AgentPackageFailure('network')
  if (/EBADENGINE|not found|Unsupported engine/i.test(output))
    return new AgentPackageFailure('runtime')
  return new AgentPackageFailure('failed')
}

// No user arguments, shell interpolation, workspace CWD, or raw diagnostics at the IPC boundary.
export function runPackageProcess(
  file: string,
  args: readonly string[],
  options: PackageProcessOptions
): Promise<string> {
  const { signal, cwd, environment, timeout, input } = options
  const invocation = createAgentProviderCliProcessInvocation(file, args)
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new AgentPackageFailure('failed'))
    const windows = process.platform === 'win32'
    const child = spawn(invocation.executable, invocation.args, {
      shell: false,
      windowsHide: true,
      detached: !windows,
      cwd,
      env: environment,
      stdio: 'pipe'
    })
    let stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      if (!child.pid) return
      if (windows) {
        const kill = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore'
        })
        kill.on('error', () => child.kill())
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          child.kill('SIGKILL')
        }
      }
    }
    const timer = setTimeout(stop, timeout)
    signal.addEventListener('abort', stop, { once: true })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (part: string) => {
      stdout = (stdout + part).slice(-8192)
    })
    child.stderr.setEncoding('utf8').on('data', (part: string) => {
      stderr = (stderr + part).slice(-8192)
    })
    child.stdin.on('error', () => {
      /* A child can exit before reading its input. */
    })
    child.stdin.end(input)
    child.on('error', (error: NodeJS.ErrnoException) => {
      reject(
        error.code === 'EACCES'
          ? new AgentPackageFailure('permission')
          : new AgentPackageFailure('runtime')
      )
    })
    child.once('close', (code) => {
      signal.removeEventListener('abort', stop)
      clearTimeout(timer)
      if (stopped) reject(new AgentPackageFailure(signal.aborted ? 'failed' : 'timeout'))
      else if (code !== 0) reject(failure(stdout + '\n' + stderr))
      else resolve((stdout || stderr).trim())
    })
  })
}
