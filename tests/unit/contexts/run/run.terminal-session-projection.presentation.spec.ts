import { createTerminalStateKey } from '../../../../src/contexts/run/presentation/view-models/terminalSessionWorkspaceMigration'
import { act, renderHook } from '@testing-library/react'
import { useTerminalSessionProjection } from '../../../../src/contexts/run/presentation/view-models/useTerminalSessionProjection'
import { terminalOutputTailMaxCharacters } from '../../../../src/contexts/run/presentation/view-models/terminalOutputTail'

const scope = {
  projectId: 'project',
  projectDirectory: '/work',
  workspaceId: 'main',
  workspaceDirectory: '/work',
  gitBranch: 'main',
  blockId: 'shell',
  runId: 'run',
  sessionId: 'session',
  generation: 1
}
const session = {
  runIdentity: scope,
  sessionId: scope.sessionId,
  status: 'running',
  output: ''
} as const

it('ignores Agent output without queuing it as an unknown shell or changing a shell transcript', () => {
  const { result } = renderHook(useTerminalSessionProjection)
  const agent = { ...scope, owner: { kind: 'agent' as const, id: scope.blockId } }
  const output = { scope: agent, sessionId: agent.sessionId, data: 'redraw', sequence: 1 }
  expect(result.current.publishOutput(output)).toBe(true)
  act(() => result.current.updateTerminalStates({ shell: session }))
  result.current.publishOutput(output)
  expect(result.current.terminalStatesRef.current.shell).toBe(session)
})

it('delivers a bounded transcript to just its viewport without committing the shell per chunk', () => {
  const render = vi.fn()
  const { result } = renderHook(() => {
    render()
    return useTerminalSessionProjection()
  })
  act(() => result.current.updateTerminalStates({ shell: session }))
  const renders = render.mock.calls.length
  const first = vi.fn()
  const other = vi.fn()
  const { terminalStateStore, publishOutput } = result.current
  const unsubscribe = terminalStateStore.subscribeOutput(scope, first)
  terminalStateStore.subscribeOutput({ ...scope, workspaceId: 'elsewhere' }, other)
  const event = { scope, sessionId: scope.sessionId, data: 'hello', sequence: 1 }
  act(() => {
    publishOutput(event)
    publishOutput({ ...event, scope: { ...scope, generation: 0 } })
    publishOutput({ ...event, scope: { ...scope, projectId: 'old' } })
    publishOutput({ ...event, data: ' world', sequence: 2 })
  })
  expect(first).toHaveBeenLastCalledWith('hello world')
  expect(other).not.toHaveBeenCalled()
  unsubscribe()
  act(() => publishOutput({ ...event, data: 'x'.repeat(terminalOutputTailMaxCharacters + 100) }))
  expect(first).toHaveBeenLastCalledWith('hello world')
  expect(render).toHaveBeenCalledTimes(renders)
  const returning = vi.fn()
  terminalStateStore.subscribeOutput(scope, returning)
  const tail = 'x'.repeat(terminalOutputTailMaxCharacters)
  expect(returning).toHaveBeenCalledWith(tail)
  act(() =>
    result.current.updateTerminalStates((states) => ({
      shell: { ...states.shell!, status: 'exited' }
    }))
  )
  expect(result.current.terminalStatesByKey.shell).toMatchObject({ status: 'exited', output: tail })
})

it('reads a returning shell by complete owner key, including output since the last status render', () => {
  const { result } = renderHook(useTerminalSessionProjection)
  const key = createTerminalStateKey('project', 'main', 'shell')
  act(() => result.current.updateTerminalStates({ [key]: session }))
  result.current.publishOutput({ scope, sessionId: 'session', data: 'ready', sequence: 1 })
  expect(result.current.readSession('project', 'main', 'shell')?.output).toBe('ready')
  expect(result.current.readSession('project', 'other', 'shell')).toBeUndefined()
})
