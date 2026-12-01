import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProjectTodoDrawer } from '../../../../src/contexts/todo/presentation/ProjectTodoDrawer'
import { blankTodo } from '../../../../src/contexts/todo/presentation/TodoSession'

import { applyDesktopTodoDrafts } from '../../../../src/contexts/todo/domain/rebaseTodoDraft'
import type { TodoApi } from '../../../../src/contexts/todo/application/ProjectTodos'
import type { TodoItem } from '../../../../src/contexts/todo/domain/ProjectTodoList'

it('saves only the fields edited in a card still displaying an older snapshot', async () => {
  let row: TodoItem = { ...blankTodo(), text: 'draft', createdAt: 1, completedAt: null }
  let changed!: (projectId: string) => void
  const listTodos = vi.fn(async () => [row])
  const api: TodoApi = {
    listTodos,
    readTodoImage: vi.fn(),
    onTodosChanged(listener) {
      changed = listener
      return () => undefined
    },
    saveTodo: async (cmd) => {
      row = applyDesktopTodoDrafts(
        [row],
        'draft' in cmd ? [cmd.draft] : cmd.drafts,
        cmd.bases ?? [],
        2
      )[0]!
    }
  }
  const createWorkspace = vi.fn()
  render(
    <ProjectTodoDrawer
      projectId="p"
      api={api}
      renderWorkspaceAction={(name) => (
        <button onClick={() => createWorkspace(name)}>创建工作区</button>
      )}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: '打开待办清单' }))
  fireEvent.click(await screen.findByRole('button', { name: 'draft' }))
  const editor = screen.getByRole('textbox', { name: '待办内容' })
  row = { ...row, note: 'Agent note', branchName: 'fix/agent' }
  await act(async () => changed('p'))
  fireEvent.change(editor, { target: { value: 'new title' } })
  await waitFor(() => expect(row.text).toBe('new title'))
  expect(row.note).toBe('Agent note')
  const branch = screen.getByRole('textbox', { name: '工作区分支名' })
  expect(branch).toHaveValue('fix/agent')
  fireEvent.click(screen.getByRole('button', { name: '创建工作区' }))
  expect(createWorkspace).toHaveBeenCalledWith('fix/agent')
  fireEvent.change(screen.getByRole('textbox', { name: '备注' }), { target: { value: '' } })
  fireEvent.change(editor, { target: { value: '' } })
  fireEvent.change(branch, { target: { value: 'fix/desktop' } })
  await waitFor(() => expect(row.branchName).toBe('fix/desktop'))
  fireEvent.change(branch, { target: { value: '' } })
  await waitFor(() => expect(row.branchName).toBeUndefined())
  expect(screen.queryByRole('button', { name: '创建工作区' })).toBeNull()
})

const url = 'https://example.org/original?q=1'
async function openCard() {
  const item = { ...blankTodo(), text: '当前卡片', links: [url], createdAt: 1, completedAt: null }
  const api = { listTodos: async () => [item], saveTodo: vi.fn(), readTodoImage: vi.fn() }
  const view = render(<ProjectTodoDrawer projectId="project" api={api} />)
  const opener = screen.getByRole('button', { name: '打开待办清单' })
  fireEvent.click(opener)
  const title = await screen.findByRole('button', { name: item.text })
  fireEvent.click(title)
  return { ...view, api, title, opener, row: title.closest<HTMLElement>('.todo-row')! }
}

it('keeps keyboard reordering and focus on the same row within its status group', async () => {
  const items = ['第一条', '第二条', '进行中条目'].map((text, index) => ({
    ...blankTodo(),
    text,
    status: index === 2 ? ('active' as const) : ('todo' as const),
    createdAt: 1,
    completedAt: null
  }))
  const api = { listTodos: async () => items, saveTodo: vi.fn(), readTodoImage: vi.fn() }
  const view = render(<ProjectTodoDrawer projectId="p" api={api} />)
  fireEvent.click(screen.getByRole('button', { name: '打开待办清单' }))
  const title = await screen.findByRole('button', { name: '第一条' })
  title.focus()
  fireEvent.keyDown(title, { key: 'ArrowUp', altKey: true })
  expect(title).toHaveFocus()
  fireEvent.keyDown(title, { key: 'ArrowUp', altKey: true })
  expect(
    Array.from(view.container.querySelectorAll('.todo-caption'), (el) => el.textContent)
  ).toEqual(['第一条', '第二条', '进行中条目'])
  expect(api.saveTodo).toHaveBeenCalledTimes(1)
})

it('allows a click to collapse only in the leading strip outside the status control', async () => {
  const { row, title, container, opener } = await openCard()
  const note = screen.getByRole('textbox', { name: '备注' })
  fireEvent.click(note)
  fireEvent.click(screen.getByRole('button', { name: /当前卡片，当前待办/ }))
  expect(row).toHaveAttribute('data-status', 'active')
  fireEvent.pointerDown(container.querySelector('.todo-scroll')!)
  fireEvent.click(container.querySelector('.todo-scroll')!)
  fireEvent.click(screen.getByRole('separator'))
  expect(title).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(row)
  expect(title).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(row.querySelector('.todo-fields')!)
  expect(title).toHaveAttribute('aria-expanded', 'true')
  const strip = () => screen.getByRole('button', { name: '收起待办「当前卡片」' })
  fireEvent.pointerDown(strip())
  expect(row.draggable).toBe(true)
  fireEvent.click(strip())
  expect(title).toHaveAttribute('aria-expanded', 'false')
  expect(title).toHaveFocus()
  fireEvent.click(title)
  fireEvent.keyDown(screen.getByRole('textbox', { name: '待办内容' }), { key: 'Escape' })
  fireEvent.click(row.querySelector('.todo-fields')!)
  expect(title).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('textbox', { name: '待办内容' })).toHaveFocus()
  fireEvent.keyDown(screen.getByRole('textbox', { name: '待办内容' }), { key: 'Escape' })
  fireEvent.click(strip())
  expect(title).toHaveAttribute('aria-expanded', 'false')
  expect(opener).toHaveAttribute('aria-expanded', 'true')
})

it('keeps IME confirmation in the editor and commits the existing title on the following Enter', async () => {
  const { api, title } = await openCard()
  const field = screen.getByRole('textbox', { name: '待办内容' })
  fireEvent.change(field, { target: { value: '输入中文' } })
  fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
  expect(field).toHaveFocus()
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(title).toHaveTextContent('输入中文')
  expect(title).toHaveAttribute('aria-expanded', 'false')
  expect(title).toHaveFocus()
  await waitFor(() =>
    expect(api.saveTodo).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({ text: '输入中文' })
      })
    )
  )
})

it('edits the complete URL inline, validates, cancels and saves without closing its card', async () => {
  const { api, title } = await openCard()
  fireEvent.keyDown(screen.getByRole('textbox', { name: '备注' }), { key: 'Escape' })
  const edit = screen.getByRole('button', { name: '编辑链接' })
  fireEvent.click(edit)
  const field = screen.getByRole('textbox', { name: '链接地址' })
  expect(field).toHaveFocus()
  expect(field).toHaveValue(url)
  fireEvent.change(field, { target: { value: 'file:///example' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(screen.getByRole('alert')).toBeVisible()
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(screen.getByRole('link')).toHaveAttribute('href', url)
  const restored = screen.getByRole('button', { name: '编辑链接' })
  expect(restored).toHaveFocus()
  expect(api.saveTodo).not.toHaveBeenCalled()
  fireEvent.click(restored)
  const updated = screen.getByRole('textbox', { name: '链接地址' })
  fireEvent.change(updated, { target: { value: 'https://EXAMPLE.com:443/edited?q=2#ref' } })
  fireEvent.keyDown(updated, { key: 'Enter' })
  const href = 'https://example.com/edited?q=2#ref'
  expect(screen.getByRole('link')).toHaveAttribute('href', href)
  expect(title).toHaveAttribute('aria-expanded', 'true')
  expect(api.saveTodo).toHaveBeenCalledWith(
    expect.objectContaining({
      draft: expect.objectContaining({ links: [href] })
    })
  )
})
