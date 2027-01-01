import React from 'react'
import { LINE_DASHES, layoutChart, pickChartTarget } from './chart-geometry.mjs'
import { ChartPatternDefs, ChartSwatch } from './ChartPatterns.jsx'
import { chartPatternStyle } from './chart-pattern-style.mjs'

const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'])

// A new chart starts from the size the last one measured. An answer is drawn again when its turn ends, and
// a chart with no height at that moment would move the chat for one frame.
let lastBox = { width: 0, fontSize: 11 }

function useMeasuredBox() {
  const ref = React.useRef(null)
  const [box, setBox] = React.useState(lastBox)
  React.useLayoutEffect(() => {
    const element = ref.current
    if (!element) return undefined
    const read = (width) => {
      const fontSize = Number.parseFloat(window.getComputedStyle(element).fontSize) || 11
      const next = Math.floor(width)
      if (next > 0) lastBox = { width: next, fontSize }
      setBox((current) => (current.width === next && current.fontSize === fontSize ? current : { width: next, fontSize }))
    }
    read(element.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => read(entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, box]
}

function tooltipContent(spec, index, formatters) {
  if (spec.series) {
    return {
      title: spec.x[index],
      rows: spec.series.map((entry, seriesIndex) => ({
        key: entry.name,
        name: entry.name,
        value: formatters.exact(entry.values[index]),
        color: spec.highlight && entry.name !== spec.highlight ? 'var(--chart-muted)' : `var(--chart-${seriesIndex + 1})`,
        patternIndex: seriesIndex,
      })),
    }
  }
  if (spec.points) {
    const point = spec.points[index]
    return {
      title: point.label,
      rows: [
        { key: 'x', name: spec.xLabel || 'X', value: formatters.plainExact(point.x) },
        { key: 'y', name: spec.yLabel || 'Y', value: formatters.exact(point.y) },
        ...(point.size !== undefined ? [{ key: 'size', name: formatters.sizeLabel, value: formatters.plainExact(point.size) }] : []),
        ...(point.group ? [{ key: 'group', name: formatters.groupLabel, value: point.group }] : []),
      ],
    }
  }
  const part = spec.parts[index]
  return {
    title: part.label,
    rows: [{ key: 'value', name: formatters.valueLabel, value: formatters.exact(part.value), color: `var(--chart-${index + 1})`, patternIndex: index }],
  }
}

function ChartTooltip({ id, target, layout, content, patternId }) {
  // Half the tooltip's widest size, so it stays inside the plot even when narrow.
  const half = Math.min(110, layout.width / 2)
  const left = Math.max(half, Math.min(layout.width - half, target.cx))
  const below = target.cy < 72
  return (
    <div
      id={id}
      role="tooltip"
      className="chart-tooltip"
      style={{ left, top: below ? target.cy + 12 : target.cy - 8, transform: `translate(-50%, ${below ? '0' : '-100%'})` }}
    >
      <div className="chart-tooltip-title">{content.title}</div>
      {content.rows.map((row) => (
        <div key={row.key} className="chart-tooltip-row">
          {row.color ? <ChartSwatch color={row.color} patternId={patternId} index={row.patternIndex} /> : null}
          <span className="chart-tooltip-name">{row.name}</span>
          <span className="chart-tooltip-value">{row.value}</span>
        </div>
      ))}
    </div>
  )
}

function Legend({ spec, patternId }) {
  const entries = spec.series
    ? spec.series.map((entry, index) => ({
      name: entry.name,
      color: spec.highlight && entry.name !== spec.highlight ? 'var(--chart-muted)' : `var(--chart-${index + 1})`,
      dash: spec.type === 'line' ? LINE_DASHES[index] : null,
    }))
    : [...new Set(spec.points.map((point) => point.group).filter(Boolean))].map((name, index) => ({ name, color: `var(--chart-${index + 1})`, dash: null }))
  if (entries.length < 2) return null
  return (
    <ul className="chart-legend">
      {entries.map((entry, index) => (
        <li key={entry.name}>
          {entry.dash === null ? (
            <ChartSwatch color={entry.color} patternId={patternId} index={index} />
          ) : (
            <svg aria-hidden="true" width="18" height="8" className="shrink-0">
              <line x1="0" x2="18" y1="4" y2="4" stroke={entry.color} strokeWidth="2" strokeDasharray={entry.dash || undefined} className="chart-line" />
            </svg>
          )}
          <span className="min-w-0 break-words">{entry.name}</span>
        </li>
      ))}
    </ul>
  )
}

function StatsRow({ spec, formatters }) {
  const show = (value) => (typeof value === 'number' ? formatters.exact(value) : value)
  return (
    <dl className="chart-stats">
      {spec.items.map((item, index) => (
        <div key={`${item.label}:${index}`} className="chart-stat">
          <dt>{item.label}</dt>
          <dd className="chart-stat-value">{show(item.value)}</dd>
          {item.change !== undefined ? <dd className="chart-stat-change">{show(item.change)}</dd> : null}
        </div>
      ))}
    </dl>
  )
}

function SegmentedLegend({ spec, layout, formatters, percent, patternId }) {
  return (
    <ul className="chart-legend chart-legend-parts">
      {spec.parts.map((part, index) => (
        <li key={part.label}>
          <ChartSwatch color={layout.segments[index].color} patternId={patternId} index={index} />
          <span className="min-w-0 break-words">{part.label}</span>
          <span className="chart-legend-value">{formatters.exact(part.value)}</span>
          {spec.format === 'percent' ? null : <span className="chart-legend-share">{percent(layout.segments[index].share)}</span>}
        </li>
      ))}
    </ul>
  )
}

function Plot({ spec, layout, name, exploreLabel, formatters, patternId }) {
  const tooltipId = React.useId()
  const [active, setActive] = React.useState(-1)
  const target = active >= 0 ? layout.targets[active] : null
  const count = layout.targets.length

  const pointAt = (event) => {
    const rect = event.currentTarget.getBoundingClientRect()
    setActive(pickChartTarget(layout, event.clientX - rect.left, event.clientY - rect.top))
  }
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      if (active >= 0) {
        event.stopPropagation()
        setActive(-1)
      }
      return
    }
    if (!NAV_KEYS.has(event.key)) return
    event.preventDefault()
    if (event.key === 'Home') return setActive(0)
    if (event.key === 'End') return setActive(count - 1)
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown'
    setActive((current) => {
      if (current < 0) return forward ? 0 : count - 1
      return Math.max(0, Math.min(count - 1, current + (forward ? 1 : -1)))
    })
  }

  return (
    <div
      className="chart-plot"
      style={{ height: layout.height }}
      tabIndex={0}
      role="group"
      aria-label={exploreLabel}
      aria-describedby={target ? tooltipId : undefined}
      onPointerMove={pointAt}
      onPointerDown={pointAt}
      onPointerLeave={() => setActive(-1)}
      onBlur={() => setActive(-1)}
      onKeyDown={onKeyDown}
    >
      <svg role="img" aria-label={name} width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`}>
        <ChartPatternDefs patternId={patternId} />
        {target?.band ? <rect className="chart-hover-band" x={target.band.x} y={target.band.y} width={target.band.width} height={target.band.height} rx="3" /> : null}
        {layout.kind === 'segmented'
          ? layout.segments.map((segment) => (
            <path key={segment.key} d={segment.d} fill={segment.color} className="chart-mark" style={chartPatternStyle(patternId, segment.index)} opacity={target && target.index !== segment.index ? 0.45 : 1} />
          ))
          : (
            <>
              {layout.grid.map((tick) => (
                <g key={tick.key}>
                  <line className="chart-grid" x1={tick.x1} x2={tick.x2} y1={tick.y1} y2={tick.y2} />
                  <text className="chart-tick" x={tick.labelX} y={tick.labelY} textAnchor={tick.anchor}>{tick.label}</text>
                </g>
              ))}
              {layout.baseline ? <line className="chart-baseline" {...layout.baseline} /> : null}
              {layout.categoryLabels.map((label) => (
                <text key={label.key} className="chart-category" x={label.x} y={label.y} textAnchor={label.anchor}>{label.text}</text>
              ))}
              {layout.axisTitles?.map((label) => (
                <text key={label.key} className="chart-axis-title" x={label.x} y={label.y} textAnchor={label.anchor}>{label.text}</text>
              ))}
              {target?.guide ? <line className="chart-guide" {...target.guide} /> : null}
              {layout.bars.map((bar) => (bar.d ? <path key={bar.key} d={bar.d} fill={bar.color} className="chart-mark" style={chartPatternStyle(patternId, bar.patternIndex)} /> : null))}
              {layout.lines.map((line) => (
                <path key={line.key} d={line.d} fill="none" stroke={line.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={line.dash || undefined} className="chart-line" />
              ))}
              {layout.dots.map((dot) => (
                <circle
                  key={dot.key}
                  cx={dot.cx}
                  cy={dot.cy}
                  r={dot.r}
                  fill={dot.color}
                  className="chart-dot"
                  style={dot.patternIndex === undefined ? undefined : chartPatternStyle(patternId, dot.patternIndex)}
                  fillOpacity={layout.ringed ? 0.85 : 1}
                />
              ))}
              {layout.directLabels.map((label) => (
                <text key={label.key} className="chart-direct-label" x={label.x} y={label.y} textAnchor={label.anchor || 'start'}>{label.text}</text>
              ))}
            </>
          )}
      </svg>
      {target ? <ChartTooltip id={tooltipId} target={target} layout={layout} content={tooltipContent(spec, active, formatters)} patternId={patternId} /> : null}
    </div>
  )
}

export default function ChartFigure({ spec, name, exploreLabel, formatters, percent }) {
  const [ref, box] = useMeasuredBox()
  const patternId = `chart-pattern-${React.useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const layout = React.useMemo(() => {
    if (spec.type === 'stats' || box.width <= 0) return null
    return layoutChart(spec, {
      width: box.width,
      fontSize: box.fontSize,
      formatTicks: formatters.ticks,
      formatPlainTicks: formatters.plainTicks,
    })
  }, [spec, box, formatters])

  // The figure around it already names the chart; the list stays readable to assistive tech.
  if (spec.type === 'stats') return <StatsRow spec={spec} formatters={formatters} />
  return (
    <div ref={ref} className="chart-body">
      {layout ? <Plot spec={spec} layout={layout} name={name} exploreLabel={exploreLabel} formatters={formatters} patternId={patternId} /> : null}
      {spec.parts && layout ? <SegmentedLegend spec={spec} layout={layout} formatters={formatters} percent={percent} patternId={patternId} /> : null}
      {!spec.parts ? <Legend spec={spec} patternId={patternId} /> : null}
    </div>
  )
}
