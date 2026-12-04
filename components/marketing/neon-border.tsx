'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Decorative neon outline for a rounded button: two soft yellow lights start at the middle of the top
 * edge, run down both sides and meet at the bottom, then start again. Put it inside a `position:relative` element.
 */
export function NeonBorder({ radius = 14 }: { radius?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  let paths: string[] = []
  if (size && size.w > 0) {
    const { w, h } = size
    const i = 1
    const r = Math.min(radius, h / 2) - i
    const side = (right: boolean) => {
      const x = right ? w - i : i
      const inner = right ? x - r : x + r
      const sweep = right ? 1 : 0
      return `M ${w / 2} ${i} H ${inner} A ${r} ${r} 0 0 ${sweep} ${x} ${i + r} V ${h - i - r} A ${r} ${r} 0 0 ${sweep} ${inner} ${h - i} H ${w / 2}`
    }
    paths = [side(true), side(false)]
  }

  return (
    <span ref={ref} className="sbu-neon" aria-hidden="true">
      {size && (
        <svg width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`}>
          {paths.map((d, n) => (
            <g key={n}>
              <path d={d} pathLength={100} className="sbu-neon-glow" />
              <path d={d} pathLength={100} className="sbu-neon-core" />
            </g>
          ))}
        </svg>
      )}
    </span>
  )
}
