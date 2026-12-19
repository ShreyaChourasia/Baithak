import type { CSSProperties } from 'react'

/** A marigold-and-mango-leaf garland hung along the top edge. Each drop sways a little on its own beat. */
export default function Toran({ className = '' }: { className?: string }) {
  const n = 72, step = 40
  const string = 'M0 5 ' + Array.from({ length: n }, (_, i) => `Q${i * step + step / 2} 10 ${(i + 1) * step} 5`).join(' ')
  return (
    <svg className={`toran ${className}`} viewBox={`0 0 ${n * step} 34`} preserveAspectRatio="xMinYMin slice" aria-hidden="true">
      <path d={string} className="toran-string" />
      {Array.from({ length: n }, (_, i) => {
        const x = i * step + step / 2
        return (
          <g key={i} className="toran-drop" style={{ '--i': i % 9 } as CSSProperties}>
            {/* a marigold at each low point of the string */}
            <line x1={x} y1={9.5} x2={x} y2={14} className="toran-thread" />
            <circle cx={x} cy={19} r={6.2} className="toran-petals" />
            <circle cx={x} cy={19} r={4.2} className="toran-petals-2" />
            <circle cx={x} cy={19} r={1.8} className="toran-eye" />
            {/* mango leaves on both sides, pointing down */}
            <path d={`M${x - 13} 7 q-3.5 9 0 15 q3.5 -6 0 -15 z`} className="toran-leaf" />
            <path d={`M${x + 13} 7 q-3.5 9 0 15 q3.5 -6 0 -15 z`} className="toran-leaf" />
          </g>
        )
      })}
    </svg>
  )
}
