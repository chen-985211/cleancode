import type { AgentPackageSource } from '../../../application/dto/AgentMaintenance'
import { AgentPackageFailure } from '../../../application/ports/AgentPackages'
import type { builtinAgentProviderIds } from '../catalog/BuiltinAgentProviderCatalog'

interface Recipe {
  readonly npm?: string
  readonly installer?: string
  readonly update?: readonly string[]
  readonly nativeBin?: string
}

const recipes: Record<(typeof builtinAgentProviderIds)[number], Recipe> = {
  'claude-code': { npm: '@anthropic-ai/claude-code', update: ['update'] },
  codex: { npm: '@openai/codex', update: ['update'] },
  opencode: { npm: '@opencode/cli', update: ['upgrade'], nativeBin: '.opencode/bin' },
  pi: { npm: '@earendil-works/pi-coding-agent', update: ['update', '--self'] },
  hermes: { installer: 'https://hermesagent.com/install.sh', update: ['update', '--yes'] },
  openclaw: { npm: 'openclaw' },
  copilot: { npm: '@github/copilot' },
  antigravity: { installer: 'https://antigravity.google/cli/install.sh', update: ['update'] },
  grok: { npm: '@xai-official/grok', update: ['update'] },
  amp: { npm: '@ampcode/cli', update: ['update'], nativeBin: '.amp/bin' },
  omp: {
    npm: '@oh-my-pi/pi-coding-agent',
    installer: 'https://raw.githubusercontent.com/can1357/oh-my-pi/main/scripts/install.sh',
    update: ['update']
  }
}

export function recipeFor(id: string): Recipe {
  if (!Object.hasOwn(recipes, id)) throw new AgentPackageFailure('runtime')
  return recipes[id as keyof typeof recipes]
}

export function releaseUrl(id: string, source: AgentPackageSource): string {
  if (source === 'brew' && id === 'opencode')
    return 'https://formulae.brew.sh/api/formula/opencode.json'
  if (id === 'antigravity') {
    const platform = process.platform === 'win32' ? 'windows' : process.platform
    const arch = process.arch === 'x64' ? 'amd64' : process.arch
    return (
      'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/' +
      platform +
      '_' +
      arch +
      '.json'
    )
  }
  const pkg = recipeFor(id).npm
  if (!pkg) throw new AgentPackageFailure('runtime')
  return 'https://registry.npmjs.org/' + pkg + '/latest'
}

// Read only the public release redirect. The API quota is shared by all
// unauthenticated clients on the same network.
export async function fetchHermesReleaseTag(signal: AbortSignal): Promise<string | null> {
  const releases = 'https://github.com/NousResearch/hermes-agent/releases/'
  const result = await fetch(releases + 'latest', {
    method: 'HEAD',
    redirect: 'manual',
    signal: AbortSignal.any([signal, AbortSignal.timeout(6000)])
  })
  const destination = result.headers.get('location')
  const prefix = releases + 'tag/'
  if (result.status !== 302 || !destination?.startsWith(prefix)) return null
  const tag = destination.slice(prefix.length)
  return /^v?[0-9][a-z0-9.+-]{0,63}$/i.test(tag) ? tag : null
}

export async function fetchPackageText(
  url: string,
  signal: AbortSignal,
  timeout: number
): Promise<string> {
  const limit = 512 * 1024
  const deadline = AbortSignal.timeout(timeout)
  try {
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.any([signal, deadline])
    })
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new AgentPackageFailure('network')
    }
    const reader = response.body.getReader()
    const parts: Uint8Array[] = []
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw new AgentPackageFailure('network')
      }
      parts.push(value)
    }
    return Buffer.concat(parts).toString('utf8')
  } catch {
    throw new AgentPackageFailure(deadline.aborted ? 'timeout' : 'network')
  }
}
