import { renderHook } from '@testing-library/react'
import {
  useDiagramRecipients,
  useDiagramAgent
} from '../../../src/presentation/app-shell/workbench/nodes/diagram/diagramRecipients'
import type { AgentSessionSnapshot } from '../../../src/contexts/agent/application/dto/AgentSessionProtocol'

it('binds drafts to one live launch in this physical workspace and never submits them', async () => {
  const scope = { projectId: 'p', workspaceId: 'main' }
  const session = {
    ...scope,
    agentId: 'a',
    sessionId: 's',
    runtime: {
      launch: { status: 'running', launchId: 'l', generation: 2 },
      terminal: { status: 'running' }
    }
  } as AgentSessionSnapshot
  const writer = { current: vi.fn().mockResolvedValue(undefined) }
  const { result, rerender } = renderHook(
    (live) => {
      useDiagramAgent('p', 'Alice', live, writer)
      return [
        useDiagramRecipients(scope),
        useDiagramRecipients({ ...scope, workspaceId: 'other' })
      ] as const
    },
    { initialProps: session }
  )
  const recipient = result.current[0][0]!
  expect(result.current[1]).toHaveLength(0)
  await recipient.fill('question')
  expect(writer.current).toHaveBeenCalledWith(
    { text: 'question', imagePaths: [], imageReferenceHeading: '' },
    { launchId: 'l', generation: 2 },
    false
  )
  rerender({ ...session, sessionId: 'new' })
  await expect(recipient.fill('stale')).rejects.toThrow()
  expect(writer.current).toHaveBeenCalledOnce()
})
