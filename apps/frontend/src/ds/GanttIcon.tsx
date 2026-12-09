import type { ReactElement, SVGAttributes } from 'react'

// The Gantt layout's icon, which twake-icons lacks: bars staggered in time.
export function GanttIcon(props: SVGAttributes<SVGSVGElement>): ReactElement {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" {...props}>
      <rect x="1" y="2" width="8" height="3" rx="1.5" />
      <rect x="5" y="6.5" width="9" height="3" rx="1.5" />
      <rect x="3" y="11" width="6" height="3" rx="1.5" />
    </svg>
  )
}
