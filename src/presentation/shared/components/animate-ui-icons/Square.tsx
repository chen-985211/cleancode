import {
  IconWrapper,
  useAnimateIconContext,
  useIconVariants,
  type IconProps
} from '@animate-ui/react/icons'
import SquareIcon from '@hugeicons/core-free-icons/SquareIcon'
import { motion } from 'motion/react'

const parts = { default: { outline: {} } }
function SquareShape({ size, ...props }: IconProps<'default'>) {
  const { controls } = useAnimateIconContext()
  const { outline } = useIconVariants(parts)
  return (
    <motion.svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
      {SquareIcon.map(([, { key, ...path }]) => (
        <motion.path
          {...path}
          key={key}
          strokeWidth={2}
          variants={outline}
          initial="initial"
          animate={controls}
        />
      ))}
    </motion.svg>
  )
}

// Hugeicons supplies the outline and Animate UI supplies its built-in stroke-drawing animation.
export function Square(props: IconProps<'default'>) {
  return <IconWrapper {...props} icon={SquareShape} animation="path" />
}
