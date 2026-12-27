import { AnimateIcon, useAnimateIconContext, useIconVariants } from '@animate-ui/react/icons'
import { ReducedMotionContext } from '@animate-ui/react/utils/motion'
import { motion, type Variants } from 'motion/react'
import { createContext, useContext, useState, type ComponentProps } from 'react'
import { diagramGlyphs, type DiagramEffect, type DiagramGlyphName } from './diagramGlyphs'

// The trigger belongs to the whole button. Only its decorative stroke mounts
// Animate UI, so idle diagrams and brand logos need no animation controllers.
const Cue = createContext<number | 'interact' | undefined>(undefined)

export function DiagramIconButton({
  storyCue,
  ...button
}: ComponentProps<'button'> & { storyCue?: number }) {
  const [hovered, hover] = useState(false)
  const [focused, focus] = useState(false)
  const enabled =
    !button.disabled && button['aria-disabled'] !== true && button['aria-disabled'] !== 'true'
  const cue = storyCue ?? (enabled && (hovered || focused) ? 'interact' : undefined)
  return (
    <Cue value={cue}>
      <button
        {...button}
        onPointerEnter={(event) => hover(event.pointerType !== 'touch')}
        onPointerLeave={() => hover(false)}
        onPointerCancel={() => hover(false)}
        onFocus={(event) => focus(event.currentTarget.matches(':focus-visible'))}
        onBlur={() => focus(false)}
      />
    </Cue>
  )
}

// Adapted from the Animate UI Lucide registry (see public/diagram-icons/NOTICE.txt).
// Every cue ends on the resting outline, even while the button retains focus.
const transition = { duration: 0.48, ease: 'easeInOut' } as const
const effects = {
  draw: {},
  // The six-tooth gear ends one tooth ahead. Reset its transform with the turn
  // itself so the resting outline does not depend on a later controller reset.
  turn: {
    initial: { rotate: 0 },
    animate: { rotate: 60, transition, transitionEnd: { rotate: 0 } }
  },
  tilt: { initial: { rotate: 0 }, animate: { rotate: [0, -14, 5, 0], transition } },
  rise: { initial: { y: 0 }, animate: { y: [0, -2.25, 0], transition } },
  nod: { initial: { y: 0 }, animate: { y: [0, 1.5, -0.5, 0], transition } },
  slide: { initial: { x: 0 }, animate: { x: [0, -2.5, 0], transition } },
  forward: { initial: { x: 0 }, animate: { x: [0, 2.5, 0], transition } },
  drop: { initial: { y: 0 }, animate: { y: [0, 2.5, 0], transition } },
  spin: { initial: { scaleX: 1 }, animate: { scaleX: [1, 0.12, 1], transition } },
  blink: { initial: { scaleY: 1 }, animate: { scaleY: [1, 1, 0.08, 1], transition } },
  cursor: {
    initial: { opacity: 1 },
    animate: { opacity: [1, 0, 1, 0, 1], transition: { ...transition, duration: 0.78 } }
  }
} satisfies Record<DiagramEffect, Variants>

function Stroke({ d, effect }: { d: string; effect: DiagramEffect }) {
  const { controls } = useAnimateIconContext()
  const { part } = useIconVariants({ default: { part: effects[effect] } })
  return <motion.path d={d} variants={part} initial="initial" animate={controls} />
}

function AnimatedStroke({ d, effect }: { d: string; effect: DiagramEffect }) {
  const draw = effect === 'draw'
  // Animate UI otherwise follows the OS and can interrupt a stroke mid-cue.
  return (
    <ReducedMotionContext value="never">
      <AnimateIcon
        asChild
        animate
        initialOnAnimateEnd
        animation={draw ? 'path' : 'default'}
        speed={draw ? 1.6 : 1}
      >
        <g>
          <Stroke d={d} effect={effect} />
        </g>
      </AnimateIcon>
    </ReducedMotionContext>
  )
}

export function DiagramGlyph({
  name,
  size = 20,
  className
}: {
  name: DiagramGlyphName
  size?: number
  className?: string
}) {
  const cue = useContext(Cue)
  const { fixed, detail, effect } = diagramGlyphs[name]
  return (
    <svg
      className={className}
      aria-hidden="true"
      focusable="false"
      data-diagram-glyph={name}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={size < 18 ? 2 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {fixed && <path d={fixed} />}
      {cue === undefined ? (
        <path d={detail} />
      ) : (
        <AnimatedStroke key={cue} d={detail} effect={effect} />
      )}
    </svg>
  )
}
