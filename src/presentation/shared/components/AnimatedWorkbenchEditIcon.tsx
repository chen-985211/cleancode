import { cloneElement, type SVGProps } from 'react'

import { Check } from './animate-ui-icons/Check'
import { Crop } from './animate-ui-icons/Crop'
import { Pencil } from './animate-ui-icons/Pencil'
import { Redo2 } from './animate-ui-icons/Redo2'
import { Square } from './animate-ui-icons/Square'
import { Undo2 } from './animate-ui-icons/Undo2'
import { X } from './animate-ui-icons/X'

const editIcons = {
  close: X,
  confirm: Check,
  crop: Crop,
  edit: Pencil,
  rectangle: Square,
  redo: Redo2,
  undo: Undo2
}

export type AnimatedWorkbenchEditRole = keyof typeof editIcons

function hasAnimatedEditIcon(action: string): action is AnimatedWorkbenchEditRole {
  return Object.hasOwn(editIcons, action)
}

export function AnimatedWorkbenchEditIcon({
  action,
  children,
  size = '1em',
  ...svgProps
}: SVGProps<SVGSVGElement> & {
  action: string
  size?: string | number
}) {
  if (!hasAnimatedEditIcon(action)) return children
  const Icon = editIcons[action]
  return cloneElement<SVGProps<SVGSVGElement>>(<Icon width={size} height={size} />, svgProps)
}
