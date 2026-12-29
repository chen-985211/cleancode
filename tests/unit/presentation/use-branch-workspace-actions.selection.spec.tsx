import { renderHook } from '@testing-library/react'

import { useBranchWorkspaceActions } from '../../../src/presentation/app-shell/coordinators/useBranchWorkspaceActions'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import {
  createRuntimeApi,
  createWorkbenchSnapshot
} from '../../fixtures/presentation/appShellFixtures'

const origin = createWorkbenchSnapshot('/tmp/alpha', 'alpha', {
  workspaceDirectory: '/tmp/alpha-worktree',
  workspaceId: 'feature-alpha'
})
const skipped = createWorkbenchSnapshot('/tmp/bravo', 'bravo')
const missing = createWorkbenchSnapshot('/tmp/charlie', 'charlie')

function renderSelection() {
  const switchBranchWorkspace = vi.fn()
  const checkoutMainWorkspaceBranch = vi.fn()
  const replaceWorkbench = vi.fn()
  const notify = vi.fn()
  vi.stubGlobal(
    'cleancode',
    createRuntimeApi({ switchBranchWorkspace, checkoutMainWorkspaceBranch })
  )
  const { result } = renderHook(
    () =>
      useBranchWorkspaceActions({
        currentWorkbench: origin,
        forgetWorkspaceTerminalStates: vi.fn(),
        notifications: { dismiss: vi.fn(), notify, update: vi.fn() },
        rememberCheckout: vi.fn(),
        rememberCreatedWorkspace: vi.fn(),
        replaceWorkbench,
        setHoveredTerminalBlockId: vi.fn(),
        setSelectedTerminalBlockId: vi.fn()
      }),
    { wrapper: ({ children }) => <I18nProvider initialLocale="zh-CN">{children}</I18nProvider> }
  )
  return {
    select: result.current.selectWorkspaceWithResult,
    checkout: result.current.checkoutMainBranch,
    checkoutMainWorkspaceBranch,
    notify,
    replaceWorkbench,
    switchBranchWorkspace
  }
}

describe('workspace selection after rapid navigation', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([skipped, createWorkbenchSnapshot('/tmp/alpha', 'alpha')])(
    'restores the visible worktree without replacing the canvas after skipping $project.name/main',
    async (intermediate) => {
      const { select, notify, replaceWorkbench, switchBranchWorkspace } = renderSelection()
      switchBranchWorkspace
        .mockResolvedValueOnce(intermediate)
        .mockRejectedValueOnce(new Error('project removed'))
        .mockResolvedValueOnce(origin)

      const first = select(intermediate, 'main')
      const last = select(missing, 'main')

      await expect(first).resolves.toBe('superseded')
      await expect(last).resolves.toBe('failed')
      expect(switchBranchWorkspace).toHaveBeenCalledTimes(3)
      expect(switchBranchWorkspace).toHaveBeenLastCalledWith({
        projectDirectory: '/tmp/alpha',
        workspaceId: 'feature-alpha'
      })
      expect(replaceWorkbench).not.toHaveBeenCalled()
      expect(notify).toHaveBeenCalledTimes(1)
    }
  )

  it('avoids a redundant restore after a superseded switch back to the visible worktree', async () => {
    const { select, replaceWorkbench, switchBranchWorkspace } = renderSelection()
    switchBranchWorkspace
      .mockResolvedValueOnce(skipped)
      .mockResolvedValueOnce(origin)
      .mockRejectedValueOnce(new Error('unavailable'))

    await expect(
      Promise.all([
        select(skipped, 'main'),
        select(origin, 'feature-alpha'),
        select(missing, 'main')
      ])
    ).resolves.toEqual(['superseded', 'superseded', 'failed'])
    expect(switchBranchWorkspace).toHaveBeenCalledTimes(3)
    expect(replaceWorkbench).not.toHaveBeenCalled()
  })

  it('does not switch again if neither pending request was applied', async () => {
    const { select, notify, switchBranchWorkspace } = renderSelection()
    switchBranchWorkspace.mockRejectedValue(new Error('unavailable'))

    await expect(Promise.all([select(skipped, 'main'), select(missing, 'main')])).resolves.toEqual([
      'superseded',
      'failed'
    ])
    expect(switchBranchWorkspace).toHaveBeenCalledTimes(2)
    expect(notify).toHaveBeenCalledTimes(1)
  })

  it('restores the selection after a failed checkout without retrying the Git operation', async () => {
    const {
      select,
      checkout,
      checkoutMainWorkspaceBranch,
      replaceWorkbench,
      switchBranchWorkspace
    } = renderSelection()
    switchBranchWorkspace.mockResolvedValueOnce(skipped).mockResolvedValueOnce(origin)
    checkoutMainWorkspaceBranch.mockRejectedValueOnce(new Error('branch unavailable'))

    await Promise.all([select(skipped, 'main'), checkout(missing, 'release')])

    expect(switchBranchWorkspace).toHaveBeenLastCalledWith({
      projectDirectory: '/tmp/alpha',
      workspaceId: 'feature-alpha'
    })
    expect(checkoutMainWorkspaceBranch).toHaveBeenCalledTimes(1)
    expect(replaceWorkbench).not.toHaveBeenCalled()
  })

  it('lets a newer click win even when restoring the visible selection fails', async () => {
    const { select, notify, replaceWorkbench, switchBranchWorkspace } = renderSelection()
    const latest = createWorkbenchSnapshot('/tmp/delta', 'delta')
    let next: ReturnType<typeof select> | undefined
    switchBranchWorkspace
      .mockResolvedValueOnce(skipped)
      .mockRejectedValueOnce(new Error('project removed'))
      .mockImplementationOnce(async () => {
        next = select(latest, 'main')
        throw new Error('origin removed')
      })
      .mockResolvedValueOnce(latest)

    const first = select(skipped, 'main')
    const last = select(missing, 'main')

    await expect(first).resolves.toBe('superseded')
    await expect(last).resolves.toBe('superseded')
    await expect(next).resolves.toBe('selected')
    expect(replaceWorkbench).toHaveBeenCalledTimes(1)
    expect(replaceWorkbench).toHaveBeenCalledWith(latest)
    expect(notify).not.toHaveBeenCalled()
  })
})
