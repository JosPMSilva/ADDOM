import React from 'react'
import Icon from '../ui/Icon.jsx'

function percentOf(value) {
  return Math.round(Number(value || 0) * 100)
}

/**
 * Percentage slider for size settings, sized to sit at a settings row's right edge.
 * Dragging calls `onPreview` so the change can be shown live; releasing (pointer,
 * key or blur) calls `onCommit` once with the final value. Values are factors (1 = 100%).
 */
export default function SettingsScaleSlider({
  id,
  value = 1,
  min = 0.5,
  max = 2,
  step = 0.05,
  defaultValue = 1,
  label = '',
  valueSuffix = '',
  resetLabel = '',
  disabled = false,
  canReset = true,
  onReset = null,
  onPreview = () => {},
  onCommit = () => {},
  dataUi = 'settings-scale-slider',
}) {
  const [draft, setDraft] = React.useState(value)
  const draggingRef = React.useRef(false)
  React.useEffect(() => {
    // Saving can finish without changing value when persistence is rejected.
    if (!draggingRef.current) setDraft(value)
  }, [value, disabled])

  const commit = React.useCallback(() => {
    if (!draggingRef.current) return
    draggingRef.current = false
    onCommit(draft)
  }, [draft, onCommit])

  const fill = `${((draft - min) / (max - min)) * 100}%`
  const defaultPosition = `${((defaultValue - min) / (max - min)) * 100}%`
  const atDefault = Math.abs(value - defaultValue) < 1e-6
  const showReset = canReset && !atDefault && !disabled

  return (
    <div className="flex items-center gap-2" data-ui={dataUi}>
      {/* The reset slot keeps its width, so the slider doesn't move when it appears. */}
      <span className="flex w-6 shrink-0 justify-center">
        {showReset ? (
          <button
            type="button"
            onClick={() => (onReset ? onReset() : onCommit(defaultValue))}
            aria-label={resetLabel}
            title={resetLabel}
            className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-panel hover:text-text-primary"
          >
            <Icon name="arrow-counter-clockwise" size={13} />
          </button>
        ) : null}
      </span>
      <div className="relative w-40">
        <input
          id={id}
          type="range"
          data-ui-range=""
          min={min}
          max={max}
          step={step}
          value={draft}
          disabled={disabled}
          aria-label={label}
          aria-valuetext={`${percentOf(draft)}%${valueSuffix ? ` ${valueSuffix}` : ''}`}
          onChange={(event) => {
            const next = Number(event.target.value)
            draggingRef.current = true
            setDraft(next)
            onPreview(next)
          }}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
          className="w-full"
          style={{ '--range-fill': fill }}
        />
        {/* Marks the default so it is easy to find again. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[calc(50%+0.55rem)] h-1 w-px -translate-x-1/2 bg-text-muted/60"
          style={{ left: defaultPosition }}
        />
      </div>
      <span className="w-11 shrink-0 text-right text-[13px] tabular-nums text-text-primary">
        {percentOf(draft)}%
        {valueSuffix ? <span className="ml-1 text-[12px] text-text-muted">{valueSuffix}</span> : null}
      </span>
    </div>
  )
}
