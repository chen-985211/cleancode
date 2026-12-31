import { fireEvent, render, screen, waitFor } from '@testing-library/react'

import { ProjectSidebar } from '../../../src/contexts/project/presentation/components/ProjectSidebar'
import { TodoWorkspaceAction } from '../../../src/presentation/app-shell/workbench/TodoWorkspaceAction'
import { createDeferred } from '../../fixtures/deferred'
import {
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'

afterEach(() => vi.unstubAllGlobals())

it.each(['todo', 'sidebar'])(
  'shows worktree creation immediately from the %s and restores the action for retry',
  async (entry) => {
    vi.stubGlobal('cleancode', createRuntimeApi())
    const workbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const branch = 'feature/stacking'
    const pending = createDeferred<boolean>()
    const create = vi.fn(async () => true).mockImplementationOnce(() => pending.promise)

    if (entry === 'todo') {
      render(
        <TodoWorkspaceAction
          branchName={branch}
          projectDirectory={workbench.project.directory}
          onCreate={create}
        />
      )
      fireEvent.click(screen.getByRole('button', { name: '创建工作区' }))
    } else {
      render(
        <ProjectSidebar
          workbenches={[workbench]}
          currentWorkbench={workbench}
          isDesktopRuntime
          onCreateBranchWorkspace={create}
          onAddProject={vi.fn()}
          onArchiveBranchWorkspace={vi.fn()}
          onCheckoutMainBranch={vi.fn()}
          onRemoveProject={vi.fn()}
          onReorderProject={vi.fn()}
          onSelectWorkspace={vi.fn()}
        />
      )
      fireEvent.contextMenu(screen.getByRole('button', { name: /alpha-project.*切换项目/ }))
      fireEvent.click(screen.getByRole('menuitem', { name: '新建Worktree…' }))
      fireEvent.change(screen.getByLabelText('分支名称'), { target: { value: branch } })
    }

    const submit = screen.getByRole('button', { name: '创建 Worktree' })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    expect(submit).toHaveTextContent('正在创建 Worktree…')
    expect(submit).toHaveAttribute('aria-busy', 'true')
    expect(submit).toBeDisabled()
    fireEvent.click(submit)
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    expect(submit).toHaveAccessibleName('正在创建 Worktree…')

    pending.resolve(false)
    await waitFor(() => expect(submit).toBeEnabled())
    expect(submit).toHaveAccessibleName('创建 Worktree')
    expect(submit).not.toHaveAttribute('aria-busy', 'true')
    expect(screen.getByLabelText('分支名称')).toHaveValue(branch)

    fireEvent.click(submit)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(create).toHaveBeenCalledTimes(2)
  }
)
