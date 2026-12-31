import { act, renderHook } from '@testing-library/react'
import { useLayoutEffect, type AnimationEvent } from 'react'

import type { WorkbenchObjectMotion } from '../../../src/presentation/app-shell/types/workbenchObjectMotion'
import { useWorkbenchObjectMotionPresentation } from '../../../src/presentation/app-shell/workbench/nodes/useWorkbenchObjectMotionPresentation'

describe('workbench object motion presentation', () => {
  it('commits the new phase directly when interrupted, including drag cancellation', () => {
    const committed: Array<WorkbenchObjectMotion['kind'] | undefined> = []
    const initialProps: { motion?: WorkbenchObjectMotion; suspended?: boolean } = {}
    const { rerender } = renderHook(
      ({ motion, suspended }: typeof initialProps) => {
        const { kind } = useWorkbenchObjectMotionPresentation(motion, undefined, suspended)
        useLayoutEffect(() => {
          committed.push(kind)
        })
      },
      { initialProps }
    )

    rerender({ motion: createMotion('group-expand') })
    rerender({ motion: { ...createMotion('group-collapse'), id: 'reverse' } })
    rerender({ suspended: true })

    expect(committed).toEqual([undefined, 'group-expand', 'group-collapse', undefined])
  })

  it('attaches a static workspace surface without another render and animates it on demand', () => {
    const render = vi.fn()
    const { result, rerender } = renderHook(
      ({ motion }: { motion?: WorkbenchObjectMotion }) => {
        render()
        return useWorkbenchObjectMotionPresentation(motion)
      },
      { initialProps: {} as { motion?: WorkbenchObjectMotion } }
    )
    const element = document.createElement('div')
    act(() => result.current.surfaceRef(element))
    expect(render).toHaveBeenCalledTimes(1)
    rerender({ motion: createMotion('delete', { x: 0, y: 0 }, { from: 1, to: 0 }) })
    expect(result.current.kind).toBe('delete')
    expect(element.style.getPropertyValue('--workbench-object-motion-scale')).toBe('1')
  })

  it('keeps a creation presentation alive when graph projection data refreshes mid-animation', () => {
    const initialProps: { readonly motion?: WorkbenchObjectMotion } = {
      motion: createMotion('create')
    }
    const { result, rerender } = renderHook(
      ({ motion }: { readonly motion?: WorkbenchObjectMotion }) =>
        useWorkbenchObjectMotionPresentation(motion),
      { initialProps }
    )

    expect(result.current.className).toBe('workbench-object-motion--create')

    rerender({ motion: undefined })

    expect(result.current.className).toBe('workbench-object-motion--create')

    act(() => result.current.onAnimationEnd(createAnimationEvent(false)))

    expect(result.current.className).toBe('')
  })

  it.each(['create', 'delete'] as const)(
    'routes a scaling %s presentation through the shared spring surface',
    (kind) => {
      const onComplete = vi.fn()
      const { result } = renderHook(() =>
        useWorkbenchObjectMotionPresentation(
          createMotion(
            kind,
            { x: 0, y: 0 },
            { from: kind === 'create' ? 0 : 1, to: kind === 'create' ? 1 : 0 }
          ),
          onComplete
        )
      )

      expect(result.current.className).toBe(
        `workbench-object-motion--${kind} workbench-object-motion--spatial`
      )

      act(() => result.current.onAnimationEnd(createAnimationEvent(false)))

      expect(onComplete).not.toHaveBeenCalled()
      expect(result.current.className).toBe(
        `workbench-object-motion--${kind} workbench-object-motion--spatial`
      )
    }
  )

  it('cancels a delete presentation when the authoritative node reappears', () => {
    const initialProps: { readonly motion?: WorkbenchObjectMotion } = {
      motion: createMotion('delete', { x: 0, y: 0 }, { from: 1, to: 0 })
    }
    const { result, rerender } = renderHook(
      ({ motion }: { readonly motion?: WorkbenchObjectMotion }) =>
        useWorkbenchObjectMotionPresentation(motion),
      { initialProps }
    )

    expect(result.current.className).toContain('workbench-object-motion--delete')

    rerender({ motion: undefined })

    expect(result.current.className).toBe('')
  })

  it('exposes the presented disclosure phase through refreshes, reversal and drag interruption', () => {
    const initialProps: { motion?: WorkbenchObjectMotion; suspended?: boolean } = {
      motion: createMotion('group-expand')
    }
    const { result, rerender } = renderHook(
      ({ motion, suspended }: typeof initialProps) =>
        useWorkbenchObjectMotionPresentation(motion, undefined, suspended),
      { initialProps }
    )
    expect(result.current.kind).toBe('group-expand')
    rerender({ motion: undefined })
    expect(result.current.kind).toBe('group-expand')
    rerender({ motion: { ...createMotion('group-collapse'), id: 'reverse' } })
    expect(result.current.kind).toBe('group-collapse')
    rerender({ motion: undefined, suspended: true })
    expect(result.current.kind).toBeUndefined()
  })

  it('exposes a spring surface for group motion without projecting a fixed CSS endpoint', () => {
    const onComplete = vi.fn()
    const { result } = renderHook(() =>
      useWorkbenchObjectMotionPresentation(
        createMotion('group-collapse', { x: -320, y: -170 }),
        onComplete
      )
    )

    expect(result.current.className).toBe(
      'workbench-object-motion--group-collapse workbench-object-motion--spatial'
    )
    expect(result.current.surfaceRef).toEqual(expect.any(Function))
    expect(result.current.style).toBeUndefined()

    act(() => result.current.onAnimationEnd(createAnimationEvent(false)))

    expect(onComplete).not.toHaveBeenCalled()
    expect(result.current.className).toBe(
      'workbench-object-motion--group-collapse workbench-object-motion--spatial'
    )
  })

  it('ignores animation events from nested terminal content', () => {
    const { result } = renderHook(() =>
      useWorkbenchObjectMotionPresentation(createMotion('create'))
    )

    act(() => result.current.onAnimationEnd(createAnimationEvent(true)))

    expect(result.current.className).toBe('workbench-object-motion--create')
  })
})

function createMotion(
  kind: WorkbenchObjectMotion['kind'],
  offset = { x: 0, y: 0 },
  scale?: WorkbenchObjectMotion['scale']
): WorkbenchObjectMotion {
  return { id: 'motion-1', kind, offset, scale }
}

function createAnimationEvent(nested: boolean): AnimationEvent<HTMLElement> {
  const currentTarget = document.createElement('div')
  return {
    currentTarget,
    target: nested ? document.createElement('span') : currentTarget
  } as unknown as AnimationEvent<HTMLElement>
}
