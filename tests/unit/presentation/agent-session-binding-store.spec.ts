import { AgentSessionBindingStore } from '../../../src/presentation/app-shell/coordinators/agentSessionBindingStore'
import { createAgentSessionSnapshot } from '../../fixtures/presentation/appShellFixtures'

const agent = {
  agentId: 'agent-1',
  projectId: 'project-1',
  workspaceId: 'main',
  providerId: 'codex',
  name: 'Agent 1',
  cleancodeMcpEnabled: true,
  layout: { position: { x: 0, y: 0 }, size: { width: 640, height: 360 } }
}
const identity = {
  blockId: agent.agentId,
  projectId: agent.projectId,
  workspaceId: agent.workspaceId,
  owner: { id: agent.agentId, kind: 'agent' as const },
  generation: 1,
  runId: 'run-1',
  sessionId: 'pty-1'
}
const session = createAgentSessionSnapshot({
  runtime: {
    ...createAgentSessionSnapshot().runtime,
    terminal: { ...createAgentSessionSnapshot().runtime.terminal, viewIdentity: identity }
  }
})
const binding = { session, agentName: agent.name, workspaceKey: 'scope' }

it('publishes only title changes for a live identity, including a conversation reset', () => {
  const store = new AgentSessionBindingStore({ forget: vi.fn() })
  store.remember(binding)
  const changed = vi.fn()
  const stop = store.subscribeTitles(changed)
  const update = (revision: number, title?: string) =>
    store.accept({
      agentId: agent.agentId,
      sessionId: session.sessionId,
      runtime: {
        ...session.runtime,
        revision,
        binding: { status: title ? 'persisted' : 'unbound', title }
      }
    })
  update(2, '处理图片')
  update(3, '处理图片')
  update(1, '旧标题')
  expect(changed).toHaveBeenCalledTimes(1)
  expect(store.read('scope', agent)?.session.runtime.binding.title).toBe('处理图片')
  update(4)
  expect(changed).toHaveBeenCalledTimes(2)
  stop()
  update(5, '新的对话')
  expect(changed).toHaveBeenCalledTimes(2)
})

it('keeps hidden runtime events current without accepting stale revisions', () => {
  const store = new AgentSessionBindingStore({ forget: vi.fn() })
  store.remember(binding)
  store.accept({
    agentId: agent.agentId,
    sessionId: session.sessionId,
    runtime: {
      ...session.runtime,
      revision: 2,
      activity: { status: 'waiting_input' }
    }
  })
  store.accept({ agentId: agent.agentId, sessionId: session.sessionId, runtime: session.runtime })
  expect(store.read('scope', agent)?.session.runtime.activity.status).toBe('waiting_input')
  expect(store.read('scope', { ...agent, providerId: 'another-provider' })).toBeNull()
  expect(store.read('scope', { ...agent, workspaceId: 'another-workspace' })).toBeNull()
})

it.each(['exited', 'suspended', 'failed', 'replacement'] as const)(
  'invalidates a hidden binding on %s',
  (status) => {
    const forget = vi.fn()
    const store = new AgentSessionBindingStore({
      forget
    })
    store.remember(binding)
    store.accept({
      agentId: agent.agentId,
      sessionId: session.sessionId,
      runtime: {
        ...session.runtime,
        revision: 2,
        terminal: {
          ...session.runtime.terminal,
          status: status === 'replacement' ? 'running' : status,
          viewIdentity:
            status === 'replacement' ? { ...identity, generation: 2, sessionId: 'pty-2' } : null
        }
      }
    })
    expect(forget).toHaveBeenCalledWith(identity)
    expect(store.read('scope', agent)).toBeNull()
  }
)

it('retains only live identity metadata when Run evicts the costly terminal view', () => {
  const store = new AgentSessionBindingStore({ forget: vi.fn() })
  store.remember(binding)
  expect(store.read('scope', agent)?.session).toBe(session)
  expect(store.read('scope', { ...agent, projectId: 'other' })).toBeNull()
  store.accept({
    agentId: agent.agentId,
    sessionId: session.sessionId,
    runtime: { ...session.runtime, revision: 2, activity: { status: 'working' } }
  })
  expect(store.read('scope', agent)?.session.runtime.activity.status).toBe('working')
  store.accept({
    agentId: agent.agentId,
    sessionId: session.sessionId,
    runtime: {
      ...session.runtime,
      revision: 3,
      terminal: { ...session.runtime.terminal, status: 'exited', viewIdentity: null }
    }
  })
  expect(store.read('scope', agent)).toBeNull()
})

it('rejects an inconsistent terminal scope even if a matching surface is present', () => {
  const store = new AgentSessionBindingStore({ forget: vi.fn() })
  store.remember({
    ...binding,
    session: {
      ...session,
      runtime: {
        ...session.runtime,
        terminal: {
          ...session.runtime.terminal,
          viewIdentity: { ...identity, workspaceId: 'wrong-workspace' }
        }
      }
    }
  })
  expect(store.read('scope', agent)).toBeNull()
})

it('does not discard the new session if an old view reports a late rejection', () => {
  const forget = vi.fn()
  const store = new AgentSessionBindingStore({ forget })
  store.remember(binding)
  const replacement = {
    ...session,
    sessionId: 'replacement',
    runtime: {
      ...session.runtime,
      terminal: {
        ...session.runtime.terminal,
        viewIdentity: { ...identity, generation: 2, sessionId: 'pty-2' }
      }
    }
  }
  store.remember({ ...binding, session: replacement })
  store.invalidate(binding)
  expect(store.read('scope', agent)?.session).toBe(replacement)
  expect(forget).toHaveBeenCalledExactlyOnceWith(identity)
})

it('isolates reading positions by workspace and terminal generation across runtime refreshes', () => {
  const store = new AgentSessionBindingStore({ forget: vi.fn() })
  store.remember(binding)
  const bookmark = store.scrollBookmark('scope', identity)!
  bookmark.topLine = 21
  store.accept({
    agentId: agent.agentId,
    sessionId: session.sessionId,
    runtime: { ...session.runtime, revision: 2, activity: { status: 'waiting_input' } }
  })
  store.remember(store.read('scope', agent)!)
  expect(store.scrollBookmark('scope', identity)).toBe(bookmark)
  expect(store.scrollBookmark('elsewhere', identity)).toBeUndefined()
  const nextIdentity = { ...identity, generation: 2 }
  expect(store.scrollBookmark('scope', nextIdentity)).toBeUndefined()
  store.remember({
    ...binding,
    session: {
      ...session,
      runtime: {
        ...session.runtime,
        terminal: { ...session.runtime.terminal, viewIdentity: nextIdentity }
      }
    }
  })
  bookmark.topLine = 35
  store.invalidate(binding)
  expect(store.scrollBookmark('scope', nextIdentity)).toEqual({})
  expect(store.scrollBookmark('scope', identity)).toBeUndefined()
})
