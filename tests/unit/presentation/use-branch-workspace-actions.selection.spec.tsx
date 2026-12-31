import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'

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
  const prepareWorkspaceReturn = vi.fn()
  const switchBranchWorkspace = vi.fn()
  const checkoutMainWorkspaceBranch = vi.fn()
  const replaceWorkbench = vi.fn()
  const notify = vi.fn()
  vi.stubGlobal(
    'cleancode',
    createRuntimeApi({ switchBranchWorkspace, checkoutMainWorkspaceBranch })
  )
  const { result, unmount } = renderHook(
    () =>
      useBranchWorkspaceActions({
        prepareWorkspaceReturn,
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
    unmount,
    prepareWorkspaceReturn,
    prepareRestoredViews: result.current.prepareRestoredViews,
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

  it('exposes the committed workspace to Agent navigation as soon as selection resolves', async () => {
    const { select, switchBranchWorkspace, replaceWorkbench } = renderSelection()
    const { result: canvas } = renderHook(() => useState(origin))
    replaceWorkbench.mockImplementation(canvas.current[1])
    switchBranchWorkspace.mockResolvedValueOnce(skipped)

    await act(async () => {
      const selection = select(skipped, 'main')
      expect(canvas.current[0]).toBe(origin)
      expect(await selection).toBe('selected')
      expect(canvas.current[0]).toBe(skipped)
    })
  })

  it('does not commit a selection released while a frame was being prepared', async () => {
    const { select, prepareWorkspaceReturn, switchBranchWorkspace, replaceWorkbench, unmount } =
      renderSelection()
    prepareWorkspaceReturn.mockImplementation(
      (_project, _workspace, signal: AbortSignal) =>
        new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
    )
    switchBranchWorkspace.mockResolvedValueOnce(skipped)
    const selection = select(skipped, 'main')
    await Promise.resolve()
    unmount()
    await expect(selection).resolves.toBe('superseded')
    expect(replaceWorkbench).not.toHaveBeenCalled()
  })

  it('lets the foreground restore take over if a preflight view disappears', async () => {
    const {
      select,
      prepareWorkspaceReturn,
      prepareRestoredViews,
      switchBranchWorkspace,
      replaceWorkbench,
      notify
    } = renderSelection()
    prepareWorkspaceReturn.mockRejectedValueOnce(new Error('released while drawing'))
    prepareRestoredViews.current = () => {
      throw new Error('view evicted')
    }
    switchBranchWorkspace.mockResolvedValueOnce(skipped)
    await expect(select(skipped, 'main')).resolves.toBe('selected')
    expect(replaceWorkbench).toHaveBeenCalledWith(skipped)
    expect(notify).not.toHaveBeenCalled()
  })

  it('aborts preflight when the real workspace selection fails', async () => {
    const { select, prepareWorkspaceReturn, switchBranchWorkspace, replaceWorkbench } =
      renderSelection()
    switchBranchWorkspace.mockRejectedValueOnce(new Error('missing'))
    await expect(select(skipped, 'main')).resolves.toBe('failed')
    expect(prepareWorkspaceReturn.mock.calls[0]![2].aborted).toBe(true)
    expect(replaceWorkbench).not.toHaveBeenCalled()
  })

  it('only restores evicted consoles after a successful selection and keeps the previous canvas until paint', async () => {
    const { prepareRestoredViews, select, replaceWorkbench, switchBranchWorkspace } =
      renderSelection()
    let painted!: () => void
    const prepare = vi.fn(
      () =>
        new Promise<void>((done) => {
          painted = done
        })
    )
    prepareRestoredViews.current = prepare
    switchBranchWorkspace.mockRejectedValueOnce(new Error('missing')).mockResolvedValueOnce(skipped)
    await expect(select(missing, 'main')).resolves.toBe('failed')
    expect(prepare).not.toHaveBeenCalled()
    const visit = select(skipped, 'main')
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledWith(skipped, expect.any(AbortSignal)))
    expect(replaceWorkbench).not.toHaveBeenCalled()
    painted()
    await expect(visit).resolves.toBe('selected')
    expect(replaceWorkbench).toHaveBeenCalledExactlyOnceWith(skipped)
  })

  it('prepares in parallel and cancels a pending presentation without losing rollback order', async () => {
    const { select, prepareWorkspaceReturn, replaceWorkbench, switchBranchWorkspace } =
      renderSelection()
    let release!: () => void
    prepareWorkspaceReturn.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        release = resolve
      })
    )
    switchBranchWorkspace
      .mockResolvedValueOnce(skipped)
      .mockRejectedValueOnce(new Error('missing'))
      .mockResolvedValueOnce(origin)
    const first = select(skipped, 'main')
    expect(switchBranchWorkspace).toHaveBeenCalledOnce()
    expect(prepareWorkspaceReturn).toHaveBeenCalledWith(
      skipped.project.id,
      'main',
      expect.any(AbortSignal)
    )
    await Promise.resolve()
    await Promise.resolve()
    expect(replaceWorkbench).not.toHaveBeenCalled()
    const last = select(missing, 'main')
    expect(prepareWorkspaceReturn.mock.calls[0]![2].aborted).toBe(true)
    release()
    await expect(first).resolves.toBe('superseded')
    await expect(last).resolves.toBe('failed')
    expect(replaceWorkbench).not.toHaveBeenCalled()
    expect(switchBranchWorkspace).toHaveBeenLastCalledWith({
      projectDirectory: '/tmp/alpha',
      workspaceId: 'feature-alpha'
    })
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
