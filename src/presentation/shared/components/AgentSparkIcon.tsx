import { forwardRef } from 'react'
import type { Icon, IconProps } from '@phosphor-icons/react'

export const AgentSparkIcon: Icon = forwardRef<SVGSVGElement, IconProps>(
  ({ size = '1em', ...svgProps }, ref) => {
    delete svgProps.alt
    delete svgProps.mirrored
    delete svgProps.weight

    return (
      <svg
        {...svgProps}
        ref={ref}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          d="M12.6 5.5H10c-3.1 0-4.65.06-6.1 1.46C2.6 8.24 2.5 9.92 2.5 13s.1 4.77 1.4 6.05C5.35 20.45 6.9 20.5 10 20.5h3.5c3.1 0 4.66-.05 6.1-1.45C20.9 17.77 21 16.08 21 13v-1.05"
          strokeWidth="1.95"
        />
        <path d="M8.4 11.5v3M15 11.5v3" strokeWidth="2.45" />
        <path
          d="M18.8 1.25c.63 2.55 1.35 3.27 3.95 3.95-2.6.68-3.32 1.4-3.95 3.95-.67-2.55-1.4-3.27-3.95-3.95 2.55-.68 3.28-1.4 3.95-3.95Z"
          fill="currentColor"
          strokeWidth="1.1"
        />
      </svg>
    )
  }
)

AgentSparkIcon.displayName = 'AgentSparkIcon'
