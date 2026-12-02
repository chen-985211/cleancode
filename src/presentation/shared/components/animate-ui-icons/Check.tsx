// Animate UI registry: https://animate-ui.com/r/icons-lucide-check.json
// Copyright (c) 2025 Elliot Sutton. See the accompanying LICENSE.
import { motion, type Variants } from 'motion/react'

import {
  getVariants,
  useAnimateIconContext,
  IconWrapper,
  type IconProps
} from '@animate-ui/react/icons'

type CheckProps = IconProps<keyof typeof animations>

const animations = {
  default: {
    path: {
      initial: {
        pathLength: 1,
        opacity: 1,
        scale: 1
      },
      animate: {
        pathLength: [0, 1],
        opacity: [0, 1],
        scale: [1, 1.1, 1],
        transition: {
          duration: 0.6,
          ease: 'easeInOut'
        }
      }
    }
  } satisfies Record<string, Variants>
} as const

function IconComponent({ size, ...props }: CheckProps) {
  const { controls } = useAnimateIconContext()
  const variants = getVariants(animations)

  return (
    <motion.svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      initial="initial"
      animate={controls}
      {...props}
    >
      <motion.path
        d="m4 12 5 5L20 6"
        variants={variants.path}
        initial="initial"
        animate={controls}
      />
    </motion.svg>
  )
}

export function Check(props: CheckProps) {
  return <IconWrapper icon={IconComponent} {...props} />
}
