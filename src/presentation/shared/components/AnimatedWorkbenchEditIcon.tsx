/*
MIT + Commons Clause License Condition

Copyright (c) 2025 Elliot Sutton

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, and distribute the Software **as part of an application, website, or product**, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

## Commons Clause Restriction

You may use this Software, including for any commercial purpose, **so long as you do not sell or redistribute the components themselves in their original form—whether alone or in a bundle.**

## No Warranty

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// Adapted from Animate UI's icons-lucide-{check,crop,pencil,undo-2,redo-2} registry items.
import { motion, type Variants } from 'motion/react'
import type { SVGProps } from 'react'

type AnimatedPath = { d: string; variants: Variants }
const pencil = { rest: { x: 0, y: 0 }, hover: { x: [0, -1, 0.5, 0], y: [0, 1, -0.5, 0] } }
const paths = {
  confirm: [
    { d: 'm4 12 5 5L20 6', variants: { rest: { pathLength: 1 }, hover: { pathLength: [0.25, 1] } } }
  ],
  crop: [
    {
      d: 'M6 2v14a2 2 0 0 0 2 2h14',
      variants: { rest: { x: 0, y: 0 }, hover: { x: [0, 1.5, 0], y: [0, -1.5, 0] } }
    },
    {
      d: 'M18 22V8a2 2 0 0 0-2-2H2',
      variants: { rest: { x: 0, y: 0 }, hover: { x: [0, -1.5, 0], y: [0, 1.5, 0] } }
    }
  ],
  edit: [
    {
      d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z M15 5l4 4',
      variants: pencil
    }
  ],
  undo: [
    {
      d: 'M11 20h3.5a5.5 5.5 0 0 0 5.5-5.5a5.5 5.5 0 0 0-5.5-5.5H4 M9 14 4 9l5-5',
      variants: { rest: { rotate: 0 }, hover: { rotate: [0, -10, 0] } }
    }
  ],
  redo: [
    {
      d: 'M13 20H9.5A5.5 5.5 0 0 1 4 14.5A5.5 5.5 0 0 1 9.5 9H20 M15 14l5-5-5-5',
      variants: { rest: { rotate: 0 }, hover: { rotate: [0, 10, 0] } }
    }
  ]
} satisfies Record<string, AnimatedPath[]>

function hasAnimatedEditIcon(role: string): role is keyof typeof paths {
  return Object.hasOwn(paths, role)
}

export function AnimatedWorkbenchEditIcon({
  action,
  children,
  size = '1em',
  ...props
}: SVGProps<SVGSVGElement> & {
  action: string
  size?: string | number
}) {
  if (!hasAnimatedEditIcon(action)) return children
  return (
    <svg
      {...props}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[action].map(({ d, variants }) => (
        <motion.path
          key={d}
          d={d}
          variants={variants}
          transition={{ duration: 0.28, ease: 'easeInOut' }}
        />
      ))}
    </svg>
  )
}
