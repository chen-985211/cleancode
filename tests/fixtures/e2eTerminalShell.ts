import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const e2eShellReadyMarker = '__CLEANCODE_E2E_SHELL_READY__'

export async function installIsolatedTerminalShell(directory: string): Promise<string> {
  if (process.platform === 'win32') return 'powershell.exe'
  // Run the real PATH probe without sourcing login profiles that could put a
  // developer's installed CLI ahead of the test executable.
  const path = join(directory, 'sh')
  await writeFile(
    path,
    `#!/bin/sh
if [ "$1" = "-ilc" ]; then
  shift
  exec /bin/sh -c "$@"
fi
# Non-interactive sh discards PS1 before handing off to the terminal.
export PS1='${e2eShellReadyMarker} '
exec /bin/sh "$@"
`,
    { mode: 0o755 }
  )
  return path
}
