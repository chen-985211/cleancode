import { AnimateIcon } from '@animate-ui/react/icons'
import { ReducedMotionContext } from '@animate-ui/react/utils/motion'
import { useState, type ButtonHTMLAttributes } from 'react'
import { WorkbenchIcon } from '../../../presentation/shared/components/WorkbenchIcons'
import type { AnimatedWorkbenchEditRole } from '../../../presentation/shared/components/AnimatedWorkbenchEditIcon'
import { usePrefersReducedMotion } from '../../../presentation/shared/hooks/usePrefersReducedMotion'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  icon: AnimatedWorkbenchEditRole
  iconSize?: number | string
  label: string
}

export function CanvasImageIconButton({ icon, iconSize = 16, label, onClick, ...button }: Props) {
  const [keyboardFocus, setKeyboardFocus] = useState(false)
  const reduced = usePrefersReducedMotion()
  const enabled =
    !button.disabled && button['aria-disabled'] !== true && button['aria-disabled'] !== 'true'
  return (
    <ReducedMotionContext value={reduced ? 'always' : 'never'}>
      <AnimateIcon asChild animateOnHover={enabled} animate={enabled && keyboardFocus} speed={2}>
        <button
          type="button"
          aria-label={label}
          title={label}
          {...button}
          onClick={enabled ? onClick : undefined}
          onFocus={(event) => setKeyboardFocus(event.currentTarget.matches(':focus-visible'))}
          onBlur={() => setKeyboardFocus(false)}
        >
          <WorkbenchIcon role={icon} size={iconSize} animated />
        </button>
      </AnimateIcon>
    </ReducedMotionContext>
  )
}
