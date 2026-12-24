import React from 'react'
import {
  ADDOM_MARK_CENTERLINE,
  ADDOM_MARK_FADE_MS,
  ADDOM_MARK_PATH,
  ADDOM_MARK_SETTLE_MS,
  ADDOM_MARK_TRACE_MS,
  ADDOM_MARK_VIEWBOX,
  ADDOM_MARK_VIEWBOX_HEIGHT,
  ADDOM_MARK_VIEWBOX_WIDTH,
} from '../../../common/ui/addom-mark.mjs'

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

// Mark-only empty-state and launch logo: traces in on mount in one stroke, then settles into
// its Dusk colors, which stay the same whatever accent is chosen.
export default function EmptyStateLogo({ height = 48, onSettled }) {
  const uid = React.useId().replaceAll(':', '')
  const [reducedMotion] = React.useState(prefersReducedMotion)
  const shouldAnimate = !reducedMotion
  const [settled, setSettled] = React.useState(reducedMotion)
  const onSettledRef = React.useRef(onSettled)
  onSettledRef.current = onSettled

  const width = Math.round((height * ADDOM_MARK_VIEWBOX_WIDTH) / ADDOM_MARK_VIEWBOX_HEIGHT)

  React.useEffect(() => {
    if (settled) {
      onSettledRef.current?.()
      return undefined
    }
    const timer = window.setTimeout(() => setSettled(true), ADDOM_MARK_TRACE_MS)
    return () => window.clearTimeout(timer)
  }, [settled])

  const clipId = `addom-mark-clip-${uid}`
  const tintId = `addom-mark-tint-${uid}`
  const softId = `addom-mark-soft-${uid}`

  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{
        width,
        height,
        '--addom-trace-ms': `${ADDOM_MARK_TRACE_MS}ms`,
        '--addom-settle-ms': `${ADDOM_MARK_SETTLE_MS}ms`,
        '--addom-fade-ms': `${ADDOM_MARK_FADE_MS}ms`,
      }}
      aria-hidden="true"
      data-ui="chat-empty-state-logo"
    >
      <svg
        width={width}
        height={height}
        viewBox={ADDOM_MARK_VIEWBOX}
        className="block"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <clipPath id={clipId}>
            <path d={ADDOM_MARK_PATH} />
          </clipPath>
          <linearGradient id={tintId} gradientUnits="userSpaceOnUse" x1="100" y1="50" x2="730" y2="430">
            <stop offset="0" stopColor="#d9847a" />
            <stop offset="0.24" stopColor="#d89d95" />
            <stop offset="0.56" stopColor="#aa7183" />
            <stop offset="0.76" stopColor="#866080" />
            <stop offset="1" stopColor="#a287ac" />
          </linearGradient>
          <radialGradient id={softId} gradientUnits="userSpaceOnUse" cx="530" cy="110" r="245">
            <stop offset="0" stopColor="#ffc2a3" stopOpacity="1" />
            <stop offset="0.45" stopColor="#ffc2a3" stopOpacity="0.5" />
            <stop offset="1" stopColor="#ffc2a3" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g
          clipPath={`url(#${clipId})`}
          className={shouldAnimate ? 'addom-mark-settle' : undefined}
          data-ui="chat-empty-state-logo-dusk"
        >
          <rect width="900" height="650" fill={`url(#${tintId})`} />
          <rect width="900" height="650" fill={`url(#${softId})`} />
        </g>

        {shouldAnimate && (
          <g clipPath={`url(#${clipId})`}>
            <path
              d={ADDOM_MARK_CENTERLINE}
              pathLength="100"
              fill="none"
              stroke="var(--color-text-subtle)"
              strokeWidth="116"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="addom-mark-trace"
            />
          </g>
        )}
      </svg>
    </div>
  )
}
