import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ProjectTodoDrawer } from '../../../../src/contexts/todo/presentation/ProjectTodoDrawer'
import { blankTodo } from '../../../../src/contexts/todo/presentation/TodoSession'
import { createDeferred } from '../../../fixtures/deferred'

const countsName = '各状态待办数'

function expectCounts(todo: number, active: number, done: number) {
  const counts = within(screen.getByRole('list', { name: countsName })).getAllByRole('listitem')
  expect(counts.map((item) => item.textContent)).toEqual([todo, active, done].map(String))
  expect(counts[0]).toHaveAccessibleName(`待办 ${todo} 项`)
  expect(counts[1]).toHaveAccessibleName(`进行中 ${active} 项`)
  expect(counts[2]).toHaveAccessibleName(`已完成 ${done} 项`)
}

it('counts all items by status for the current project, including hidden completed items', async () => {
  const items = (['todo', 'todo', 'active', 'done', 'done', 'done'] as const).map((status, i) => ({
    ...blankTodo(),
    text: `记录 ${i}`,
    status,
    createdAt: 1,
    completedAt: status === 'done' ? 2 : null
  }))
  const api = {
    listTodos: vi.fn(async (project: string) => (project === 'a' ? items : [])),
    saveTodo: vi.fn(),
    readTodoImage: vi.fn()
  }
  const view = render(<ProjectTodoDrawer projectId="a" api={api} />)
  fireEvent.click(screen.getByRole('button', { name: '打开待办清单' }))
  await screen.findByRole('button', { name: '记录 0' })
  expectCounts(2, 1, 3)
  fireEvent.click(screen.getByRole('button', { name: '隐藏已完成' }))
  expectCounts(2, 1, 3)
  fireEvent.click(screen.getByRole('button', { name: /^记录 0，当前待办/ }))
  expectCounts(1, 2, 3)
  fireEvent.click(screen.getByRole('button', { name: /^记录 0，当前进行中/ }))
  expectCounts(1, 1, 4)

  view.rerender(<ProjectTodoDrawer projectId="b" api={api} />)
  fireEvent.click(await screen.findByRole('button', { name: '记一条' }))
  expectCounts(0, 0, 0)
  fireEvent.change(screen.getByRole('textbox', { name: '待办内容' }), {
    target: { value: '新条目' }
  })
  expectCounts(1, 0, 0)
  view.rerender(<ProjectTodoDrawer projectId="a" api={api} />)
  expectCounts(1, 1, 4)
})

it('shows counts only after the project list has loaded successfully', async () => {
  const firstRead = createDeferred<void>()
  const api = {
    listTodos: vi
      .fn()
      .mockImplementationOnce(async () => {
        await firstRead.promise
        throw new Error('List unavailable')
      })
      .mockResolvedValue([]),
    saveTodo: vi.fn(),
    readTodoImage: vi.fn()
  }
  render(<ProjectTodoDrawer projectId="project" api={api} />)
  fireEvent.click(screen.getByRole('button', { name: '打开待办清单' }))
  expect(screen.getByRole('status')).toHaveTextContent('正在读取清单')
  expect(screen.queryByRole('list', { name: countsName })).toBeNull()
  firstRead.resolve()
  await screen.findByRole('alert')
  expect(screen.queryByRole('list', { name: countsName })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  await waitFor(() => expectCounts(0, 0, 0))
})
