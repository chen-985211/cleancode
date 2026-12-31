import { startWithProjectTree } from '../../../fixtures/presentation/projectSidebar'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import { ProjectSidebar } from '../../../../src/contexts/project/presentation/components/ProjectSidebar'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'

describe('project sidebar navigation semantics', () => {
  beforeEach(startWithProjectTree)

  it('moves one shared selection material between workspaces while semantic selection updates immediately', () => {
    const createWorkspaceWorkbench = (currentWorkspaceId: string) =>
      createWorkbenchSnapshot('/tmp/motion-project', 'motion-project', {
        workspaceId: currentWorkspaceId,
        workspaces: [
          {
            workspaceId: 'main',
            workspaceKind: 'default',
            displayName: 'main',
            directory: '/tmp/motion-project',
            gitBranch: 'main',
            isCurrent: currentWorkspaceId === 'main'
          },
          {
            workspaceId: 'feature',
            workspaceKind: 'linked-worktree',
            displayName: 'feat/like',
            directory: '/tmp/motion-project-feature',
            gitBranch: 'feat/like',
            isCurrent: currentWorkspaceId === 'feature'
          }
        ]
      })
    const offsetWidth = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute('data-selection-motion-option') ? 224 : 0
      })
    const offsetHeight = vi
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute('data-selection-motion-option') ? 32 : 0
      })
    const offsetTop = vi
      .spyOn(HTMLElement.prototype, 'offsetTop', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.selectionMotionOption === 'feature' ? 34 : 0
      })

    try {
      const mainWorkbench = createWorkspaceWorkbench('main')
      const props = {
        currentWorkbench: mainWorkbench,
        isDesktopRuntime: true,
        onAddProject: vi.fn(),
        onArchiveBranchWorkspace: vi.fn(),
        onCheckoutMainBranch: vi.fn(),
        onCreateBranchWorkspace: vi.fn(),
        onRemoveProject: vi.fn(),
        onReorderProject: vi.fn(),
        onSelectWorkspace: vi.fn(),
        workbenches: [mainWorkbench]
      }
      const { rerender } = render(<ProjectSidebar {...props} />)
      const workspaceList = document.querySelector('.workspace-list')
      const indicator = workspaceList?.querySelector('.workspace-list__selection')

      expect(workspaceList).toHaveAttribute('data-selection-motion-ready', 'true')
      expect(indicator).toHaveAttribute('data-selection-motion-target', 'main')
      expect(indicator).toHaveAttribute('data-selection-motion-state', 'settled')
      expect(screen.getByRole('button', { name: 'main 默认工作区' })).toHaveAttribute(
        'aria-current',
        'page'
      )

      const featureWorkbench = createWorkspaceWorkbench('feature')
      rerender(
        <ProjectSidebar
          {...props}
          currentWorkbench={featureWorkbench}
          workbenches={[featureWorkbench]}
        />
      )

      expect(indicator).toHaveAttribute('data-selection-motion-target', 'feature')
      expect(indicator).toHaveAttribute('data-selection-motion-state', 'moving')
      expect(screen.getByRole('button', { name: 'feat/like 独立工作区' })).toHaveAttribute(
        'aria-current',
        'page'
      )
      expect(screen.getByRole('button', { name: 'main 默认工作区' })).not.toHaveAttribute(
        'aria-current'
      )
    } finally {
      offsetWidth.mockRestore()
      offsetHeight.mockRestore()
      offsetTop.mockRestore()
    }
  })

  it('opens the hovered project’s branch selector independently and clears its menu when switching', () => {
    const alpha = createWorkbenchSnapshot('/tmp/alpha', 'alpha', { gitBranch: 'main' })
    const beta = createWorkbenchSnapshot('/tmp/beta', 'beta', { gitBranch: 'develop' })
    const props = {
      workbenches: [alpha, beta],
      isDesktopRuntime: true,
      onAddProject: vi.fn(),
      onArchiveBranchWorkspace: vi.fn(),
      onCheckoutMainBranch: vi.fn(),
      onCreateBranchWorkspace: vi.fn(),
      onRemoveProject: vi.fn(),
      onReorderProject: vi.fn(),
      onSelectWorkspace: vi.fn()
    }
    const { rerender } = render(<ProjectSidebar {...props} currentWorkbench={alpha} />)
    const trigger = (branch: string) =>
      screen.getByRole('button', { name: `选择默认工作区分支 ${branch}` })
    fireEvent.click(trigger('develop'))
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'develop' })
    ).toBeEnabled()
    expect(props.onSelectWorkspace).not.toHaveBeenCalled()
    fireEvent.change(screen.getByPlaceholderText('搜索分支'), { target: { value: 'old query' } })

    rerender(<ProjectSidebar {...props} currentWorkbench={beta} />)
    expect(trigger('main')).toHaveAttribute('aria-expanded', 'false')
    expect(trigger('develop')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '切换到默认工作区 main' }))
    expect(props.onSelectWorkspace).toHaveBeenCalledWith(alpha, 'main')

    rerender(<ProjectSidebar {...props} currentWorkbench={alpha} />)
    expect(trigger('main')).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger('develop'))
    expect(screen.getByPlaceholderText('搜索分支')).toHaveValue('')
  })

  it('places a compact add-project action at the far edge of the projects heading', () => {
    const workbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const onAddProject = vi.fn()

    render(
      <ProjectSidebar
        workbenches={[workbench]}
        currentWorkbench={workbench}
        isDesktopRuntime
        onAddProject={onAddProject}
        onArchiveBranchWorkspace={vi.fn()}
        onCheckoutMainBranch={vi.fn()}
        onCreateBranchWorkspace={vi.fn()}
        onRemoveProject={vi.fn()}
        onReorderProject={vi.fn()}
        onSelectWorkspace={vi.fn()}
      />
    )

    const projectsHeader = screen
      .getByRole('heading', { name: '项目' })
      .closest('.project-sidebar__section-header')

    expect(projectsHeader).not.toBeNull()
    const addProjectButton = within(projectsHeader as HTMLElement).getByRole('button', {
      name: '添加项目'
    })
    expect(addProjectButton).toHaveClass('icon-button', 'icon-button--small')
    expect(addProjectButton).not.toHaveTextContent('添加项目')
    expect(addProjectButton.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument()

    fireEvent.click(addProjectButton)
    expect(onAddProject).toHaveBeenCalledOnce()
    expect(document.querySelector('.project-sidebar__actions')).not.toBeInTheDocument()
  })

  it('describes a project without git instead of presenting a fake main branch', () => {
    const workbench = createWorkbenchSnapshot('/tmp/non-git-project', 'non-git-project')

    render(
      <ProjectSidebar
        workbenches={[workbench]}
        currentWorkbench={workbench}
        isDesktopRuntime
        onAddProject={vi.fn()}
        onArchiveBranchWorkspace={vi.fn()}
        onCheckoutMainBranch={vi.fn()}
        onCreateBranchWorkspace={vi.fn()}
        onRemoveProject={vi.fn()}
        onReorderProject={vi.fn()}
        onSelectWorkspace={vi.fn()}
      />
    )

    const defaultWorkspace = screen.getByRole('button', {
      name: 'Git 未初始化 默认工作区'
    })

    expect(within(defaultWorkspace).getByText('Git 未初始化')).toBeInTheDocument()
    expect(within(defaultWorkspace).queryByText('默认工作区')).not.toBeInTheDocument()
    expect(within(defaultWorkspace).queryByText('main')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /选择默认工作区分支/ })).not.toBeInTheDocument()
  })

  it('identifies the current workspace and preserves complete navigation labels', async () => {
    const projectName = 'a-project-name-that-does-not-fit-in-the-sidebar'
    const workbench = createWorkbenchSnapshot('/tmp/long-project', projectName, {
      gitBranch: 'main'
    })

    render(
      <ProjectSidebar
        workbenches={[workbench]}
        currentWorkbench={workbench}
        isDesktopRuntime
        onAddProject={vi.fn()}
        onArchiveBranchWorkspace={vi.fn()}
        onCheckoutMainBranch={vi.fn()}
        onCreateBranchWorkspace={vi.fn()}
        onRemoveProject={vi.fn()}
        onReorderProject={vi.fn()}
        onSelectWorkspace={vi.fn()}
      />
    )

    const projectButton = screen.getByRole('button', { name: '收起项目 ' + projectName })
    fireEvent.keyDown(document, { key: 'Tab' })
    fireEvent.focus(projectButton)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(`收起项目 ${projectName}`)
    fireEvent.blur(projectButton)
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument())

    const workspaceButton = screen.getByRole('button', { name: '切换到默认工作区 main' })
    expect(workspaceButton).toHaveAttribute('aria-current', 'page')
    fireEvent.keyDown(document, { key: 'Tab' })
    fireEvent.focus(workspaceButton)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('main')
  })

  it('collapses a project without selecting or changing its current workspace', async () => {
    const workbench = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const onSelectWorkspace = vi.fn()

    render(
      <ProjectSidebar
        workbenches={[workbench]}
        currentWorkbench={workbench}
        isDesktopRuntime
        onAddProject={vi.fn()}
        onArchiveBranchWorkspace={vi.fn()}
        onCheckoutMainBranch={vi.fn()}
        onCreateBranchWorkspace={vi.fn()}
        onRemoveProject={vi.fn()}
        onReorderProject={vi.fn()}
        onSelectWorkspace={onSelectWorkspace}
      />
    )

    const collapseProject = screen.getByRole('button', { name: '收起项目 alpha-project' })
    expect(collapseProject).toHaveAttribute('aria-expanded', 'true')
    expect(collapseProject.querySelector('svg:not(.project-folder)')).toBeNull()
    expect(collapseProject.querySelector('.project-folder')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('button', { name: 'Git 未初始化 默认工作区' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '新建分支工作区' }))
    expect(screen.getByLabelText('分支名称')).toBeVisible()

    fireEvent.click(collapseProject)

    expect(onSelectWorkspace).not.toHaveBeenCalled()
    expect(collapseProject).toHaveAttribute('aria-expanded', 'false')
    fireEvent.keyDown(document, { key: 'Tab' })
    fireEvent.focus(collapseProject)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('展开项目 alpha-project')
    const collapsedWorkspaceList = document.getElementById(
      `project-${workbench.project.id}-workspaces`
    )
    const collapsedDisclosure = collapsedWorkspaceList?.closest('.project-card__disclosure')
    expect(collapsedWorkspaceList).toBeInTheDocument()
    expect(collapsedDisclosure).toHaveAttribute('aria-hidden', 'true')
    expect(collapsedDisclosure).toHaveAttribute('inert')
    expect(screen.queryByRole('button', { name: 'Git 未初始化 默认工作区' })).toBeNull()
    const closingBranchForm = document.querySelector('.branch-workspace-surface')
    expect(closingBranchForm).toHaveAttribute('data-surface-motion-state', 'closing')
    expect(closingBranchForm).toHaveAttribute('inert')
    fireEvent.transitionEnd(closingBranchForm!, { propertyName: 'transform' })
    expect(closingBranchForm).not.toBeInTheDocument()

    fireEvent.click(collapseProject)

    expect(screen.getByRole('button', { name: 'Git 未初始化 默认工作区' })).toBeVisible()
    expect(screen.queryByLabelText('分支名称')).not.toBeInTheDocument()
    expect(onSelectWorkspace).not.toHaveBeenCalled()
  })

  it('keeps project disclosure state independent for each project', () => {
    const alpha = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const beta = createWorkbenchSnapshot('/tmp/beta-project', 'beta-project')

    render(
      <ProjectSidebar
        workbenches={[alpha, beta]}
        currentWorkbench={alpha}
        isDesktopRuntime
        onAddProject={vi.fn()}
        onArchiveBranchWorkspace={vi.fn()}
        onCheckoutMainBranch={vi.fn()}
        onCreateBranchWorkspace={vi.fn()}
        onRemoveProject={vi.fn()}
        onReorderProject={vi.fn()}
        onSelectWorkspace={vi.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '收起项目 alpha-project' }))

    expect(
      within(screen.getByRole('group', { name: '项目 alpha-project' })).queryByRole('button', {
        name: 'Git 未初始化 默认工作区'
      })
    ).not.toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: '项目 beta-project' })).getByRole('button', {
        name: 'Git 未初始化 默认工作区'
      })
    ).toBeVisible()
  })

  it('reorders a project only after the pointer crosses the drag threshold', () => {
    const alpha = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const beta = createWorkbenchSnapshot('/tmp/beta-project', 'beta-project')
    const gamma = createWorkbenchSnapshot('/tmp/gamma-project', 'gamma-project')
    const onReorderProject = vi.fn()

    render(
      <ProjectSidebar
        workbenches={[alpha, beta, gamma]}
        currentWorkbench={alpha}
        isDesktopRuntime
        onAddProject={vi.fn()}
        onArchiveBranchWorkspace={vi.fn()}
        onCheckoutMainBranch={vi.fn()}
        onCreateBranchWorkspace={vi.fn()}
        onRemoveProject={vi.fn()}
        onReorderProject={onReorderProject}
        onSelectWorkspace={vi.fn()}
      />
    )

    const projectList = document.querySelector<HTMLElement>('.project-list')!
    const projectCards = [...document.querySelectorAll<HTMLElement>('.project-card')]
    mockRect(projectList, { top: 100, bottom: 400 })
    mockRect(projectCards[0]!, { top: 100, bottom: 180 })
    mockRect(projectCards[1]!, { top: 190, bottom: 270 })
    mockRect(projectCards[2]!, { top: 280, bottom: 360 })

    const gammaTitle = screen.getByRole('button', { name: 'gamma-project' })
    fireEvent.pointerDown(gammaTitle, { button: 0, pointerId: 1, clientX: 20, clientY: 300 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 22, clientY: 302 })
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 22, clientY: 302 })

    expect(onReorderProject).not.toHaveBeenCalled()

    fireEvent.pointerDown(gammaTitle, { button: 0, pointerId: 2, clientX: 20, clientY: 300 })
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 20, clientY: 101 })

    expect(projectCards[2]!.style.getPropertyValue('--project-reorder-y')).toBe('-199px')

    fireEvent.pointerUp(window, { pointerId: 2, clientX: 20, clientY: 101 })

    expect(onReorderProject).toHaveBeenCalledWith(gamma, '/tmp/alpha-project')
    expect(screen.getByRole('button', { name: '收起项目 gamma-project' })).toHaveAttribute(
      'aria-expanded',
      'true'
    )
  })

  it('cancels an armed project reorder with Escape', () => {
    const alpha = createWorkbenchSnapshot('/tmp/alpha-project', 'alpha-project')
    const beta = createWorkbenchSnapshot('/tmp/beta-project', 'beta-project')
    const onReorderProject = vi.fn()

    render(
      <ProjectSidebar
        workbenches={[alpha, beta]}
        currentWorkbench={alpha}
        isDesktopRuntime
        onAddProject={vi.fn()}
        onArchiveBranchWorkspace={vi.fn()}
        onCheckoutMainBranch={vi.fn()}
        onCreateBranchWorkspace={vi.fn()}
        onRemoveProject={vi.fn()}
        onReorderProject={onReorderProject}
        onSelectWorkspace={vi.fn()}
      />
    )

    const projectList = document.querySelector<HTMLElement>('.project-list')!
    const projectCards = [...document.querySelectorAll<HTMLElement>('.project-card')]
    mockRect(projectList, { top: 100, bottom: 300 })
    mockRect(projectCards[0]!, { top: 100, bottom: 180 })
    mockRect(projectCards[1]!, { top: 190, bottom: 270 })

    const betaTitle = screen.getByRole('button', { name: 'beta-project' })
    fireEvent.pointerDown(betaTitle, { button: 0, pointerId: 2, clientX: 20, clientY: 210 })
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 20, clientY: 101 })
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 20, clientY: 101 })

    expect(onReorderProject).not.toHaveBeenCalled()
  })
})

function mockRect(element: HTMLElement, input: { readonly top: number; readonly bottom: number }) {
  element.getBoundingClientRect = vi.fn(() => ({
    bottom: input.bottom,
    height: input.bottom - input.top,
    left: 0,
    right: 240,
    top: input.top,
    width: 240,
    x: 0,
    y: input.top,
    toJSON: () => ({})
  }))
}
