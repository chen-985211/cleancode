import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProjectTodoDrawer } from '../../../src/contexts/todo/presentation/ProjectTodoDrawer'
import { blankTodo } from '../../../src/contexts/todo/presentation/TodoSession'
import {
  readTodoDropMode,
  writeTodoDropMode
} from '../../../src/contexts/todo/presentation/todoDropPreference'
import type { TodoAgentContent } from '../../../src/contexts/todo/application/ProjectTodos'
import type { AgentPromptWriter } from '../../../src/presentation/app-shell/coordinators/useAgentTerminalView'
import { useTodoAgentDrop } from '../../../src/presentation/app-shell/workbench/nodes/agent/useTodoAgentDrop'
import { AgentConsole } from '../../../src/presentation/app-shell/workbench/nodes/agent/AgentConsole'
import type { AgentToolApprovalController } from '../../../src/presentation/app-shell/workbench/nodes/agent/agentToolApprovalTypes'
import {
  createAgentSessionSnapshot,
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'
import { createDeferred } from '../../fixtures/deferred'
import { NotificationContext } from '../../../src/presentation/app-shell/app-features/notifications/useNotifications'
import { ignoreAppNotifications } from '../../../src/presentation/shared/notifications/appNotifications'

const { pastePrompt } = vi.hoisted(() => ({ pastePrompt: vi.fn<AgentPromptWriter>() }))
vi.mock('../../../src/presentation/app-shell/coordinators/useAgentTerminalView', () => ({
  useAgentTerminalView: () => ({ promptWriter: { current: pastePrompt }, search: null })
}))

describe('project to-do drag and drop', () => {
  it('uses only the grabbed title and status for the native drag image, then releases it', async () => {
    const first = {
      ...blankTodo(),
      text: '当前条目',
      status: 'active' as const,
      createdAt: 1,
      completedAt: null
    }
    const second = { ...first, id: 'other', text: '旁边的条目', note: '旁边的备注' }
    render(
      <ProjectTodoDrawer
        projectId="project"
        api={{
          listTodos: async () => [first, second],
          saveTodo: vi.fn(),
          readTodoImage: vi.fn()
        }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: '打开待办清单' }))
    const row = (await screen.findByRole('button', { name: first.text })).closest('.todo-row')!
    const setDragImage = vi.fn<(element: HTMLElement, x: number, y: number) => void>()
    fireEvent.dragStart(row, { dataTransfer: { setData: vi.fn(), setDragImage } })
    expect(setDragImage).toHaveBeenCalledOnce()
    const [[preview]] = setDragImage.mock.calls
    expect(preview).toHaveTextContent(first.text)
    expect(preview).not.toHaveTextContent(second.text)
    expect(preview.querySelector('.todo-dot--active')).toBeTruthy()
    expect(preview.querySelector('textarea, button, img')).toBeNull()
    fireEvent.dragEnd(row)
    expect(preview.isConnected).toBe(false)
  })
  it('allows dragging a saved row while preserving native text selection in its editor', async () => {
    const item = { ...blankTodo(), text: '任务', createdAt: 1, completedAt: null }
    render(
      <ProjectTodoDrawer
        projectId="project"
        api={{ listTodos: async () => [item], saveTodo: vi.fn(), readTodoImage: vi.fn() }}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: '打开待办清单' }))
    const title = await screen.findByRole('button', { name: item.text })
    const row = title.closest<HTMLElement>('.todo-row')!
    fireEvent.pointerDown(title)
    expect(row.draggable).toBe(true)
    fireEvent.click(title)
    fireEvent.pointerDown(screen.getByRole('textbox', { name: '待办内容' }))
    expect(row.draggable).toBe(false)
  })
  it.each([
    ['title', 'editing', 'fill'],
    ['note', 'editing', 'send'],
    ['title', 'reading', 'send'],
    ['note', 'reading', 'fill']
  ] as const)('copies only selected %s text while %s in %s mode', async (field, state, mode) => {
    const snippet = ' 一段🙂\n  第二行 '
    const value = '前缀' + snippet + '后缀'
    const item = {
      ...blankTodo(),
      text: field === 'title' ? value : '任务标题',
      note: field === 'note' ? value : '另有备注',
      links: ['https://example.org/'],
      createdAt: 1,
      completedAt: null
    }
    const api = { listTodos: async () => [item], saveTodo: vi.fn(), readTodoImage: vi.fn() }
    const prepareTodoForAgent = vi.fn()
    vi.stubGlobal('cleancode', { prepareTodoForAgent })
    const previous = readTodoDropMode()
    writeTodoDropMode(mode)
    onTestFinished(() => {
      writeTodoDropMode(previous)
      document.getSelection()?.removeAllRanges()
      vi.unstubAllGlobals()
    })
    const writer = { current: vi.fn<AgentPromptWriter>() }
    function Target({ projectId }: { projectId: string }) {
      const handlers = useTodoAgentDrop(
        projectId,
        'Agent',
        createAgentSessionSnapshot({ projectId, sessionId: 'agent' }),
        writer
      )
      return <section aria-label={projectId} {...handlers} />
    }
    render(
      <>
        <ProjectTodoDrawer projectId="same" api={api} />
        <Target projectId="same" />
        <Target projectId="other" />
      </>
    )
    fireEvent.click(screen.getByRole('button', { name: '打开待办清单' }))
    const title = await screen.findByText(item.text, {
      selector: '.todo-caption',
      normalizer: (s) => s
    })
    fireEvent.click(title)
    const row = title.closest<HTMLElement>('.todo-row')!
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: field === 'title' ? '待办内容' : '备注'
    })
    let origin: HTMLElement
    if (state === 'editing') {
      origin = editor
      editor.focus()
      editor.setSelectionRange(2, 2 + snippet.length, 'backward')
    } else {
      fireEvent.keyDown(editor, { key: 'Escape' })
      origin = field === 'title' ? title : row.querySelector<HTMLElement>('.todo-note')!
      const range = document.createRange()
      range.setStart(origin.firstChild!, 2)
      range.setEnd(origin.firstChild!, 2 + snippet.length)
      const selection = document.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      expect(selection.toString()).toBe(snippet)
      fireEvent.click(origin, { detail: 1 })
      expect(row).not.toHaveAttribute('data-editing')
    }
    fireEvent.pointerDown(origin)
    expect(row.draggable).toBe(false)
    const formats = new Map([['text/plain', snippet]])
    const dataTransfer = {
      get types() {
        return [...formats.keys()]
      },
      getData: (key: string) => formats.get(key) ?? '',
      setData: (key: string, value: string) => formats.set(key, value),
      setDragImage: vi.fn<(image: HTMLElement, x: number, y: number) => void>(),
      clearData: () => formats.clear()
    }
    fireEvent.dragStart(origin, { dataTransfer })
    expect(dataTransfer.setDragImage.mock.calls[0]?.[0].textContent).toBe(snippet)
    expect(formats.get('text/plain')).toBe(snippet)
    document.getSelection()?.removeAllRanges()
    editor.setSelectionRange(0, 0)
    const other = screen.getByRole('region', { name: 'other' })
    fireEvent.dragOver(other, { dataTransfer })
    expect(other).not.toHaveAttribute('data-todo-drop-target')
    fireEvent.drop(other, { dataTransfer })
    const target = screen.getByRole('region', { name: 'same' })
    fireEvent.dragOver(target, { dataTransfer })
    expect(target).toHaveAttribute('data-todo-drop-target', 'true')
    fireEvent.drop(target, { dataTransfer })
    fireEvent.drop(target, { dataTransfer })
    await waitFor(() => expect(writer.current).toHaveBeenCalledOnce())
    expect(writer.current).toHaveBeenCalledWith(
      expect.objectContaining({ text: snippet, imagePaths: [] }),
      expect.objectContaining({ launchId: expect.any(String) }),
      mode === 'send'
    )
    expect(prepareTodoForAgent).not.toHaveBeenCalled()
    expect(api.saveTodo).not.toHaveBeenCalled()
  })
  it('finishes an accepted drop when an approval opens but ignores new drops on the panel', async () => {
    const workbench = createWorkbenchSnapshot('/repo/app', 'app')
    const item = { ...blankTodo(), text: '待处理的附件', createdAt: 1, completedAt: null }
    const api = { listTodos: async () => [item], saveTodo: vi.fn(), readTodoImage: vi.fn() }
    const pending = createDeferred<TodoAgentContent>()
    const prepareTodoForAgent = vi.fn(() => pending.promise)
    vi.stubGlobal('cleancode', { ...createRuntimeApi(), prepareTodoForAgent })
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const controller: AgentToolApprovalController = {
      approvals: [
        {
          phase: 'awaiting',
          request: {
            agentId: 'default-agent',
            approvalId: 'pending',
            projectDirectory: '/repo/app',
            workspaceId: 'main',
            sessionId: 'agent-main',
            summary: 'Merge',
            toolName: 'todo_merge',
            target: {
              kind: 'todo_merge',
              rows: [
                { id: 'a', text: 'A' },
                { id: 'b', text: 'B' }
              ]
            }
          }
        }
      ],
      approve: vi.fn(),
      reject: vi.fn(),
      clearForAgent: vi.fn(),
      dismiss: vi.fn(),
      locate: vi.fn()
    }
    function tree(approvalController?: AgentToolApprovalController) {
      return (
        <>
          <ProjectTodoDrawer projectId={workbench.project.id} api={api} />
          <AgentConsole
            currentWorkbench={workbench}
            currentWorkspace={workbench.project.workspaces[0]}
            approvalController={approvalController}
          />
        </>
      )
    }
    const view = render(tree())
    fireEvent.click(screen.getByRole('button', { name: '打开待办清单' }))
    const row = (await screen.findByRole('button', { name: item.text })).closest('.todo-row')!
    const target = view.container.querySelector('.agent-console')!
    const formats = new Map<string, string>()
    const dataTransfer = {
      get types() {
        return [...formats.keys()]
      },
      setData: (type: string, value: string) => formats.set(type, value),
      getData: (type: string) => formats.get(type) ?? '',
      setDragImage: vi.fn()
    }
    fireEvent.dragStart(row, { dataTransfer })
    fireEvent.drop(target, { dataTransfer })
    await waitFor(() => expect(prepareTodoForAgent).toHaveBeenCalledOnce())
    view.rerender(tree(controller))
    const panel = screen.getByRole('region', { name: 'Agent 工具授权' })
    fireEvent.dragStart(row, { dataTransfer })
    fireEvent.dragOver(panel, { dataTransfer })
    expect(target).not.toHaveAttribute('data-todo-drop-target')
    fireEvent.drop(panel, { dataTransfer })
    fireEvent.dragEnd(row)
    await act(async () =>
      pending.resolve({
        title: item.text,
        note: '',
        links: [],
        imagePaths: ['/fixture/preview.png']
      })
    )
    expect(pastePrompt).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ text: item.text, imagePaths: ['/fixture/preview.png'] }),
      { launchId: 'launch-1', generation: 1 },
      false
    )
    expect(prepareTodoForAgent).toHaveBeenCalledOnce()
  })

  it.each(['replaced session', 'unreadable image'] as const)(
    'leaves the target input alone after a %s',
    async (failure) => {
      const item = { ...blankTodo(), text: '任务', createdAt: 1, completedAt: null }
      const writer = { current: vi.fn<AgentPromptWriter>() }
      const api = { listTodos: async () => [item], saveTodo: vi.fn(), readTodoImage: vi.fn() }
      const pending = createDeferred<void>()
      const prepareTodoForAgent = vi.fn(async (): Promise<TodoAgentContent> => {
        await pending.promise
        if (failure === 'unreadable image') throw new Error('missing image')
        return { title: item.text, note: '', links: [], imagePaths: [] }
      })
      const notifications = { ...ignoreAppNotifications, notify: vi.fn(() => '') }
      vi.stubGlobal('cleancode', { prepareTodoForAgent })
      onTestFinished(() => {
        vi.unstubAllGlobals()
      })
      const received = new Map<string, string>()
      const dataTransfer = {
        setDragImage: vi.fn(),
        get types() {
          return [...received.keys()]
        },
        setData: (key: string, value: string) => received.set(key, value),
        getData: (key: string) => received.get(key) ?? ''
      }
      function Target({ sessionId }: { sessionId: string }) {
        const handlers = useTodoAgentDrop(
          'project',
          'Agent',
          createAgentSessionSnapshot({ projectId: 'project', sessionId }),
          writer
        )
        return <section aria-label="target" {...handlers} />
      }
      function tree(sessionId: string) {
        return (
          <NotificationContext.Provider value={notifications}>
            <ProjectTodoDrawer projectId="project" api={api} />
            <Target sessionId={sessionId} />
          </NotificationContext.Provider>
        )
      }
      const view = render(tree('first'))
      fireEvent.click(screen.getByRole('button', { name: '打开待办清单' }))
      const title = await screen.findByRole('button', { name: item.text })
      fireEvent.dragStart(title.closest('.todo-row')!, { dataTransfer })
      const target = screen.getByRole('region', { name: 'target' })
      fireEvent.dragOver(target, { dataTransfer })
      expect(target).toHaveAttribute('data-todo-drop-target', 'true')
      fireEvent.drop(target, { dataTransfer })
      fireEvent.drop(target, { dataTransfer })
      await waitFor(() =>
        expect(prepareTodoForAgent).toHaveBeenCalledExactlyOnceWith({
          projectId: 'project',
          id: item.id
        })
      )
      if (failure === 'replaced session') view.rerender(tree('second'))
      await act(async () => pending.resolve())
      expect(writer.current).not.toHaveBeenCalled()
      expect(notifications.notify).toHaveBeenCalledOnce()
    }
  )
})
