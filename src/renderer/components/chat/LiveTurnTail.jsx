import { useContext, useEffect, useState } from 'react'
import { formatExecutionTime } from './execution-time-format.mjs'
import { LiveTailContext } from './live-tail-context.mjs'

export function ElapsedHeaderLabel({ active = false, startedAt = 0, completedAt = 0, locale }) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => setTick((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [active])
  const start = Number(startedAt || 0) || 0
  if (start <= 0) return null
  const end = active ? Date.now() : Number(completedAt || 0) || start
  return (
    <span className="chat-typo-exec-header-elapsed shrink-0">
      {formatExecutionTime({
        seconds: Math.max(0, (end - start) / 1000),
        startedAt: start,
        locale,
      })}
    </span>
  )
}

/** The turn's time, beside the row that says what is happening now. */
export default function LiveTurnTail({ startedAt = 0, locale }) {
  return (
    <span className="flex min-h-7 shrink-0 items-center pl-2" data-ui="live-turn-tail">
      <ElapsedHeaderLabel active startedAt={startedAt} locale={locale} />
    </span>
  )
}

/** A step row's first line, with the turn's time beside it while the row says what is happening. */
export function RowHeading({ children }) {
  const tail = useContext(LiveTailContext)
  return <div data-live-row={tail?.props.rolls ? 'true' : undefined} className={tail ? 'flex *:first:w-auto *:first:min-w-0' : 'flex *:first:min-w-0 *:first:flex-1'}>{children}{tail}</div>
}
