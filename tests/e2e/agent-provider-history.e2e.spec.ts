// @vitest-environment node

import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { historyProviders, installHistoryClis } from '../fixtures/contexts/agent/fakeHistoryCli'
import { installIsolatedTerminalShell } from '../fixtures/e2eTerminalShell'
import { writeAgentTerminalInput } from '../support/e2eAgentRuntime'
import { pollUntilState } from '../support/e2ePolling'
import { createE2eTerminalEnvironment, prependE2ePath } from '../support/e2eTerminal'
import {
  closeElectronApp,
  createE2eWorkbench,
  electronScenarioTimeoutMs,
  launchApp,
  readAuthenticatedTerminalProviderMetadata,
  readOnlyJsonFile,
  teardownE2eScenario,
  waitForProcessIdExit,
  type E2eScenarioResources
} from '../support/e2eWorkbench'

interface Binding {
  agentId: string
  providerId: string
  providerSessionRef: { value: string } | null
}

let resources: E2eScenarioResources
afterEach(async ({ task }) => {
  await teardownE2eScenario({
    resources,
    taskFailed: task.result?.state === 'fail',
    taskName: task.name
  })
})

it(
  'recovers each CLI history after a full restart, including two Agents of the same kind in one project',
  async () => {
    resources = {}
    const workbench = await createE2eWorkbench('cleancode-history')
    resources.workbench = workbench
    const root = workbench.appStateDirectory
    const { bin, overrides } = await installHistoryClis(root)
    const environment = {
      ...createE2eTerminalEnvironment({ SHELL: await installIsolatedTerminalShell(bin) }),
      PATH: prependE2ePath(bin),
      CLEANCODE_TEST_DISABLE_AGENT_AUTOSTART: '0'
    }
    const open = async () => {
      const app = await launchApp(workbench, { environment })
      resources.electronApp = app
      const page = await app.firstWindow()
      resources.page = page
      await page.waitForLoadState('domcontentloaded')
      return { app, page }
    }
    const { app, page } = await open()
    await page.evaluate(async (providerOverrides) => {
      await window.cleancode!.updateAgentProviderPreferences({ providerOverrides })
    }, overrides)
    await page.getByRole('button', { name: '添加项目' }).click()
    const [target] = await pollUntilState({
      description: 'project with primary workspace',
      observe: () => page.evaluate(() => window.cleancode!.listWorkbenches()),
      accept: (all) => all.length === 1,
      timeoutMs: 10000
    })
    const providers = [...historyProviders, 'copilot']
    await page.evaluate(
      async ({ project, graph, providers }) => {
        const api = window.cleancode!
        for (const [index, providerId] of providers.entries()) {
          await api.createWorkspaceAgent({
            agentId: 'a-' + index,
            projectId: project.id,
            workspaceId: graph.workspaceId,
            projectDirectory: project.directory,
            workspaceDirectory: project.directory,
            gitBranch: null,
            providerId,
            initialPosition: { x: 20 + index * 15, y: 20 + index * 15 }
          })
        }
      },
      { ...target!, providers }
    )
    await page.reload()
    const bindings = async () => {
      const store = JSON.parse(await readOnlyJsonFile(root, 'agent-sessions.json')) as {
        workspaces: { agents: Binding[] }[]
      }
      return store.workspaces
        .flatMap((workspace) =>
          workspace.agents.map((agent) => ({
            agentId: agent.agentId,
            key: agent.providerSessionRef
              ? agent.providerId + '-' + agent.providerSessionRef.value
              : null
          }))
        )
        .sort((a, b) => a.agentId.localeCompare(b.agentId))
    }
    const initial = await pollUntilState({
      description: 'all independent CLI conversations bound and accepting terminal input',
      observe: async () => ({ agents: await bindings(), files: await readdir(bin) }),
      accept: ({ agents, files }) =>
        agents.length === providers.length &&
        agents.every((agent) => agent.key && files.includes(agent.key + '.ready')),
      timeoutMs: 25000
    })
    const { agents } = initial
    expect(new Set(agents.map((agent) => agent.key)).size).toBe(providers.length)
    for (const { agentId } of agents) {
      const terminal = page.locator(
        '[data-agent-terminal-agent-id="' + agentId + '"][data-agent-terminal-session-id]'
      )
      await writeAgentTerminalInput(page, terminal, 'history-' + agentId + '\r')
    }
    const sent = agents.map((agent) => 'history-' + agent.agentId)
    const readHistory = (suffix: string) =>
      Promise.all(
        agents.map(({ key }) => readFile(join(bin, key + suffix), 'utf8').catch(() => null))
      )
    await pollUntilState({
      description: 'each CLI to save the input sent through its own PTY',
      observe: () => readHistory(''),
      accept: (observed) => observed.every((message, index) => message === sent[index]),
      timeoutMs: 10000
    })
    expect(await readOnlyJsonFile(root, 'agent-sessions.json')).not.toContain('history-a-')
    const host = await readAuthenticatedTerminalProviderMetadata(root)
    expect(host).not.toBeNull()
    await closeElectronApp(app)
    resources.electronApp = undefined
    resources.page = undefined
    await waitForProcessIdExit(host!.processId, 5000)
    await open()
    const recovered = await pollUntilState({
      description: 'all CLI processes to replay their original history from their own store',
      observe: () => readHistory('.restored'),
      accept: (messages) => messages.every(Boolean),
      timeoutMs: 25000
    })
    expect(recovered).toEqual(sent)
    expect(await bindings()).toEqual(agents)
  },
  electronScenarioTimeoutMs * 2
)
