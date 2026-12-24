import React from 'react'
import FieldRow from '../ui/FieldRow.jsx'

/**
 * Settings row with a slider over fixed stops (agents at once, subagents per
 * task). Dragging only moves the draft; releasing (pointer, key or blur) calls
 * `onCommit` once with the chosen stop. Same geometry as the size sliders.
 */
export default function AgentStepSlider({
  label,
  description,
  stops,
  value,
  formatStop = String,
  disabled = false,
  onCommit,
  dataUi,
  nested = false,
}) {
  const id = React.useId()
  // A saved number between stops (set before the slider existed) shows at the nearest stop.
  const indexOf = React.useCallback((stop) => {
    const exact = stops.indexOf(stop)
    if (exact >= 0 || typeof stop !== 'number') return Math.max(0, exact)
    return stops.reduce((best, candidate, index) => (
      Math.abs(candidate - stop) < Math.abs(stops[best] - stop) ? index : best), 0)
  }, [stops])
  const [draft, setDraft] = React.useState(() => indexOf(value))
  const draggingRef = React.useRef(false)
  React.useEffect(() => {
    if (!draggingRef.current) setDraft(indexOf(value))
  }, [indexOf, value])

  const commit = React.useCallback(() => {
    if (!draggingRef.current) return
    draggingRef.current = false
    if (stops[draft] !== value) onCommit(stops[draft])
  }, [draft, onCommit, stops, value])

  const shown = formatStop(stops[draft])
  return (
    <div data-ui={dataUi} data-nested={nested ? 'true' : undefined} className="contents">
      <FieldRow label={label} description={description} htmlFor={id} className={nested ? 'pl-5' : ''}>
        <span className="flex items-center gap-2">
          <input
            id={id}
            type="range"
            data-ui-range=""
            min="0"
            max={stops.length - 1}
            step="1"
            value={draft}
            disabled={disabled}
            aria-valuetext={shown}
            onChange={(event) => {
              draggingRef.current = true
              setDraft(Number(event.target.value))
            }}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
            className="w-40"
            style={{ '--range-fill': `${(draft / (stops.length - 1)) * 100}%` }}
          />
          <span className="min-w-[2.75rem] shrink-0 text-right text-[13px] tabular-nums text-text-primary">{shown}</span>
        </span>
      </FieldRow>
    </div>
  )
}
