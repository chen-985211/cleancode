import type { AgentTelemetryContribution } from '../../../application/ports/AgentProviderContribution'
import { createTemporaryProviderConfig } from '../shared/TemporaryProviderConfig'
import {
  hasSessionFlag,
  type DeclarativeTerminalCliSession
} from '../terminal-cli/DeclarativeTerminalCliSession'
import {
  createProviderSessionFileReporter,
  createSessionReportWriterSource
} from '../terminal-cli/ProviderSessionFileReporter'
import { sessionUuid, uuidSession } from '../terminal-cli/UuidTerminalCliSession'

export function createAntigravitySession() {
  const session: DeclarativeTerminalCliSession = {
    ...uuidSession('antigravity', ['--conversation']),
    conflictsWithSession: (args) =>
      hasSessionFlag(args, [
        '--conversation',
        '--continue',
        '--resume',
        '--settings',
        '-r',
        '-c',
        '-settings',
        '--r',
        '--c'
      ])
  }
  const telemetry: AgentTelemetryContribution = {
    signals: { activity: false, sessionIdentity: true },
    async prepare(command) {
      const path = await createProviderSessionFileReporter(
        command,
        session.sessionRefCodec,
        'antigravity-session'
      )
      const script = command.artifacts.track(
        'antigravity-title-command',
        await createTemporaryProviderConfig('cleancode-agy-', 'title.mjs', titleScript(path))
      )
      const title = {
        type: 'command',
        enabled: true,
        command:
          process.platform === 'win32'
            ? '"%CLEANCODE_AGY_NODE%" "%CLEANCODE_AGY_TITLE%"'
            : '"$CLEANCODE_AGY_NODE" "$CLEANCODE_AGY_TITLE"'
      }
      const settings = command.artifacts.track(
        'antigravity-launch-settings',
        await createTemporaryProviderConfig(
          'cleancode-agy-',
          'settings.json',
          JSON.stringify({ title })
        )
      )
      return {
        args: ['--settings', settings.path],
        env: { CLEANCODE_AGY_NODE: process.execPath, CLEANCODE_AGY_TITLE: script.path }
      }
    }
  }
  return { session, telemetry }
}

// The CLI supplies structured title metadata on stdin. During startup an empty
// conversation_id is normal, including when resuming an existing conversation.
function titleScript(path: string): string {
  return (
    createSessionReportWriterSource(path) +
    String.raw`
try {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    if (input.length + chunk.length > 65536) process.exit(0);
    input += chunk;
  }
  const { conversation_id: id, conversation_title: title } = JSON.parse(input);
  if (typeof id === 'string' && ${sessionUuid}.test(id)) {
    reportSession(id, title);
    if (typeof title === 'string') process.stdout.write(title.replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, 256));
  } else if (id === '' && JSON.parse(readFileSync(reportPath, 'utf8') || '{}').value) {
    // Only an explicit switch after this process has reported an ID clears it.
    reportSession(null);
  }
} catch { /* Unavailable metadata must not interrupt the conversation. */ }
`
  )
}
