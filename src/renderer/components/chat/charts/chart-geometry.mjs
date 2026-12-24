import { scaleBand, scaleLinear, scalePoint, scaleSqrt } from 'd3-scale'
import { line as d3Line } from 'd3-shape'

const BAR_MAX = 24
const BAR_GAP = 2
const CORNER = 4
const SEGMENT_HEIGHT = 28
const LINE_DASHES = ['', '7 3', '2 3', '9 3 2 3', '4 4', '12 3', '2 6', '6 2 2 2']
const WIDE_CHARACTER = /[ᄀ-ᇿ⺀-꓏가-힣豈-﫿︰-﹯＀-｠￠-￦]/u

export function estimateTextWidth(text, fontSize = 11) {
  let units = 0
  for (const character of String(text)) units += WIDE_CHARACTER.test(character) ? 1 : 0.56
  return units * fontSize
}

export function fitText(text, maxWidth, fontSize = 11) {
  const source = String(text)
  if (estimateTextWidth(source, fontSize) <= maxWidth) return source
  let kept = ''
  for (const character of source) {
    if (estimateTextWidth(`${kept}${character}…`, fontSize) > maxWidth) break
    kept += character
  }
  return kept ? `${kept.trimEnd()}…` : ''
}

// A filled mark: only the corners named are rounded, so a bar stays square at its baseline.
export function roundedPath(x, y, width, height, { tl = 0, tr = 0, br = 0, bl = 0 } = {}) {
  const limit = Math.min(width / 2, height / 2)
  const [a, b, c, d] = [tl, tr, br, bl].map((radius) => Math.max(0, Math.min(radius, limit)))
  return [
    `M${x + a},${y}`,
    `H${x + width - b}`,
    b ? `A${b},${b} 0 0 1 ${x + width},${y + b}` : '',
    `V${y + height - c}`,
    c ? `A${c},${c} 0 0 1 ${x + width - c},${y + height}` : '',
    `H${x + d}`,
    d ? `A${d},${d} 0 0 1 ${x},${y + height - d}` : '',
    `V${y + a}`,
    a ? `A${a},${a} 0 0 1 ${x + a},${y}` : '',
    'Z',
  ].join('')
}

function barPath(horizontal, position, thickness, from, to, rounded) {
  const start = Math.min(from, to)
  const length = Math.abs(to - from)
  if (length <= 0) return ''
  if (horizontal) {
    const towardEnd = to >= from
    return roundedPath(start, position, length, thickness, rounded
      ? (towardEnd ? { tr: CORNER, br: CORNER } : { tl: CORNER, bl: CORNER })
      : {})
  }
  const upward = to <= from
  return roundedPath(position, start, thickness, length, rounded
    ? (upward ? { tl: CORNER, tr: CORNER } : { bl: CORNER, br: CORNER })
    : {})
}

function valueDomain(spec) {
  let low
  let high
  if (spec.type === 'stacked-bar') {
    const totals = spec.x.map((_, index) => spec.series.reduce((sum, entry) => sum + entry.values[index], 0))
    low = 0
    high = Math.max(...totals)
  } else {
    const values = spec.series.flatMap((entry) => entry.values).filter((value) => value !== null)
    low = Math.min(...values)
    high = Math.max(...values)
    if (spec.type === 'bar') {
      low = Math.min(0, low)
      high = Math.max(0, high)
    } else if (low >= 0 && low <= high * 0.5) {
      low = 0
    }
  }
  if (low === high) return low === 0 ? [0, 1] : [Math.min(0, low), Math.max(0, high)]
  return [low, high]
}

function seriesColor(spec, index) {
  if (spec.highlight && spec.series[index].name !== spec.highlight) return 'var(--chart-muted)'
  return `var(--chart-${index + 1})`
}

function thinnedLabels(names, positions, slot, fontSize) {
  const longest = Math.max(...names.map((name) => estimateTextWidth(name, fontSize)))
  const step = Math.max(1, Math.ceil((Math.min(longest, 120) + 8) / Math.max(slot, 1)))
  return names.flatMap((name, index) => {
    if (index % step !== 0) return []
    return [{ text: fitText(name, Math.max(slot * step - 6, 28), fontSize), position: positions[index] }]
  })
}

function spreadLabels(labels, gap, low, high) {
  const sorted = [...labels].sort((a, b) => a.y - b.y)
  sorted.forEach((label, index) => {
    if (index > 0) label.y = Math.max(label.y, sorted[index - 1].y + gap)
  })
  let overflow = (sorted.at(-1)?.y ?? high) - high
  for (let index = sorted.length - 1; index >= 0 && overflow > 0; index -= 1) {
    sorted[index].y -= overflow
    overflow = index > 0 ? sorted[index - 1].y + gap - sorted[index].y : 0
  }
  sorted.forEach((label) => { label.y = Math.max(label.y, low) })
  return sorted
}

function layoutVertical(spec, { width, fontSize, formatTicks }) {
  const isLine = spec.type === 'line'
  const height = width < 480 ? 220 : 280
  const top = 10
  const bottom = height - fontSize - 14
  const y = scaleLinear().domain(valueDomain(spec)).nice(5).range([bottom, top])
  const tickValues = y.ticks(width < 360 ? 4 : 5)
  const tickLabels = formatTicks(tickValues)
  const left = Math.ceil(Math.max(...tickLabels.map((label) => estimateTextWidth(label, fontSize)))) + 8
  const directNames = isLine && spec.series.length >= 2 && spec.series.length <= 4 && width >= 440
  const gutter = directNames
    ? Math.min(112, Math.ceil(Math.max(...spec.series.map((entry) => estimateTextWidth(entry.name, fontSize)))) + 10)
    : 8
  const right = width - gutter
  const indexes = spec.x.map((_, index) => index)
  const band = scaleBand().domain(indexes).range([left, right]).paddingInner(0.28).paddingOuter(0.14)
  const point = scalePoint().domain(indexes).range([left + 4, right - 4])
  const center = (index) => (isLine ? point(index) : band(index) + band.bandwidth() / 2)
  const slot = spec.x.length > 1 ? Math.abs(center(1) - center(0)) : right - left
  const zero = y(Math.max(y.domain()[0], Math.min(0, y.domain()[1])))

  const lines = []
  const dots = []
  const bars = []
  const directLabels = []
  if (isLine) {
    const path = d3Line().defined((value) => value !== null).x((_, index) => point(index)).y((value) => y(value))
    spec.series.forEach((entry, seriesIndex) => {
      const color = seriesColor(spec, seriesIndex)
      lines.push({ key: entry.name, d: path(entry.values), color, dash: LINE_DASHES[seriesIndex] })
      entry.values.forEach((value, index) => {
        if (value === null) return
        const isolated = (entry.values[index - 1] ?? null) === null && (entry.values[index + 1] ?? null) === null
        if (spec.x.length <= 16 || isolated) dots.push({ key: `${entry.name}:${index}`, cx: point(index), cy: y(value), r: 4, color })
      })
      if (directNames) {
        const last = entry.values.findLastIndex((value) => value !== null)
        directLabels.push({
          key: entry.name,
          x: right + 8,
          y: y(entry.values[last]) + fontSize * 0.35,
          text: fitText(entry.name, gutter - 10, fontSize),
        })
      }
    })
  } else if (spec.type === 'stacked-bar') {
    const thickness = Math.min(BAR_MAX, band.bandwidth())
    spec.x.forEach((_, index) => {
      const position = center(index) - thickness / 2
      const present = spec.series.map((entry) => entry.values[index]).map((value, seriesIndex) => ({ value, seriesIndex })).filter((part) => part.value > 0)
      let sum = 0
      present.forEach((part, partIndex) => {
        const from = y(sum)
        sum += part.value
        const isLast = partIndex === present.length - 1
        const to = isLast ? y(sum) : Math.min(from - 1, y(sum) + BAR_GAP)
        bars.push({ key: `${part.seriesIndex}:${index}`, d: barPath(false, position, thickness, from, to, isLast), color: seriesColor(spec, part.seriesIndex), patternIndex: part.seriesIndex })
      })
    })
  } else {
    const count = spec.series.length
    const thickness = Math.max(2, Math.min(BAR_MAX, (band.bandwidth() - BAR_GAP * (count - 1)) / count))
    const mixed = count === 1 && spec.series[0].values.some((value) => value < 0) && spec.series[0].values.some((value) => value > 0)
    spec.x.forEach((_, index) => {
      const groupWidth = thickness * count + BAR_GAP * (count - 1)
      spec.series.forEach((entry, seriesIndex) => {
        const value = entry.values[index]
        const position = center(index) - groupWidth / 2 + seriesIndex * (thickness + BAR_GAP)
        const color = mixed ? (value < 0 ? 'var(--chart-negative)' : 'var(--chart-positive)') : seriesColor(spec, seriesIndex)
        bars.push({ key: `${seriesIndex}:${index}`, d: barPath(false, position, thickness, zero, y(value), true), color, patternIndex: seriesIndex })
      })
    })
  }

  const targets = indexes.map((index) => {
    const values = spec.series.map((entry) => entry.values[index]).filter((value) => value !== null)
    const peak = spec.type === 'stacked-bar' ? values.reduce((sum, value) => sum + value, 0) : Math.max(...values, y.domain()[0])
    const halfSlot = Math.max(slot / 2, 12)
    return {
      index,
      cx: center(index),
      cy: y(peak),
      band: isLine ? null : { x: Math.max(left, center(index) - halfSlot), y: top, width: Math.min(halfSlot * 2, right - left), height: bottom - top },
      guide: isLine ? { x1: center(index), x2: center(index), y1: top, y2: bottom } : null,
    }
  })
  const axisLabels = thinnedLabels(spec.x, indexes.map(center), slot, fontSize)

  return {
    kind: 'cartesian',
    axis: 'x',
    width,
    height,
    grid: tickValues.map((value, index) => ({ key: value, x1: left, x2: right, y1: y(value), y2: y(value), label: tickLabels[index], labelX: left - 8, labelY: y(value) + fontSize * 0.35, anchor: 'end' })),
    baseline: isLine ? null : { x1: left, x2: right, y1: zero, y2: zero },
    categoryLabels: axisLabels.map((label) => ({ key: `${label.position}`, text: label.text, x: label.position, y: bottom + fontSize + 6, anchor: 'middle' })),
    lines,
    dots,
    bars,
    directLabels: spreadLabels(directLabels, fontSize + 3, top + fontSize, bottom),
    targets,
  }
}

function shouldLayOutHorizontally(spec, width, fontSize) {
  if (spec.type === 'line') return false
  if (spec.orientation) return spec.orientation === 'horizontal'
  if (spec.x.length > 24) return false
  const longest = Math.max(...spec.x.map((name) => estimateTextWidth(name, fontSize)))
  return longest + 8 > (width - 48) / spec.x.length
}

function layoutHorizontal(spec, { width, fontSize, formatTicks }) {
  const stacked = spec.type === 'stacked-bar'
  const count = stacked ? 1 : spec.series.length
  const thickness = count === 1 ? 16 : 10
  const rowHeight = Math.max(26, thickness * count + BAR_GAP * (count - 1) + 10)
  const top = 4
  const bottom = top + rowHeight * spec.x.length
  const height = bottom + fontSize + 12
  const longest = Math.max(...spec.x.map((name) => estimateTextWidth(name, fontSize)))
  const left = Math.ceil(Math.min(longest, width * 0.38)) + 8
  const initial = scaleLinear().domain(valueDomain(spec)).nice(5)
  const right = width - 12
  const x = initial.range([left, right])
  const tickCount = Math.max(2, Math.min(6, Math.floor((right - left) / 72)))
  const tickValues = x.ticks(tickCount)
  const tickLabels = formatTicks(tickValues)
  const zero = x(Math.max(x.domain()[0], Math.min(0, x.domain()[1])))
  const rowCenter = (index) => top + rowHeight * index + rowHeight / 2
  const mixed = count === 1 && !stacked && spec.series[0].values.some((value) => value < 0) && spec.series[0].values.some((value) => value > 0)

  const bars = []
  spec.x.forEach((_, index) => {
    if (stacked) {
      const position = rowCenter(index) - thickness / 2
      const present = spec.series.map((entry, seriesIndex) => ({ value: entry.values[index], seriesIndex })).filter((part) => part.value > 0)
      let sum = 0
      present.forEach((part, partIndex) => {
        const from = x(sum)
        sum += part.value
        const isLast = partIndex === present.length - 1
        const to = isLast ? x(sum) : Math.max(from + 1, x(sum) - BAR_GAP)
        bars.push({ key: `${part.seriesIndex}:${index}`, d: barPath(true, position, thickness, from, to, isLast), color: seriesColor(spec, part.seriesIndex), patternIndex: part.seriesIndex })
      })
      return
    }
    const groupHeight = thickness * count + BAR_GAP * (count - 1)
    spec.series.forEach((entry, seriesIndex) => {
      const value = entry.values[index]
      const position = rowCenter(index) - groupHeight / 2 + seriesIndex * (thickness + BAR_GAP)
      const color = mixed ? (value < 0 ? 'var(--chart-negative)' : 'var(--chart-positive)') : seriesColor(spec, seriesIndex)
      bars.push({ key: `${seriesIndex}:${index}`, d: barPath(true, position, thickness, zero, x(value), true), color, patternIndex: seriesIndex })
    })
  })

  return {
    kind: 'cartesian',
    axis: 'y',
    width,
    height,
    grid: tickValues.map((value, index) => ({ key: value, x1: x(value), x2: x(value), y1: top, y2: bottom, label: tickLabels[index], labelX: x(value), labelY: bottom + fontSize + 6, anchor: 'middle' })),
    baseline: { x1: zero, x2: zero, y1: top, y2: bottom },
    categoryLabels: spec.x.map((name, index) => ({ key: `${index}`, text: fitText(name, left - 8, fontSize), x: left - 8, y: rowCenter(index) + fontSize * 0.35, anchor: 'end' })),
    lines: [],
    dots: [],
    bars,
    directLabels: [],
    targets: spec.x.map((_, index) => ({
      index,
      // A stack ends at its total; side-by-side bars at the longest.
      cx: Math.min(right, stacked
        ? x(spec.series.reduce((sum, entry) => sum + Math.max(0, entry.values[index] ?? 0), 0))
        : Math.max(...spec.series.map((entry) => x(entry.values[index])))),
      cy: rowCenter(index),
      band: { x: left, y: top + rowHeight * index, width: right - left, height: rowHeight },
      guide: null,
    })),
  }
}

function paddedDomain(values) {
  const low = Math.min(...values)
  const high = Math.max(...values)
  if (low === high) return [low - (Math.abs(low) || 1) * 0.5, high + (Math.abs(high) || 1) * 0.5]
  const padding = (high - low) * 0.08
  return [low - padding, high + padding]
}

function layoutScatter(spec, { width, fontSize, formatTicks, formatPlainTicks }) {
  const height = width < 480 ? 260 : 320
  const top = spec.yLabel ? fontSize + 12 : 10
  const bottom = height - fontSize - (spec.xLabel ? fontSize + 22 : 14)
  const y = scaleLinear().domain(paddedDomain(spec.points.map((point) => point.y))).nice(5).range([bottom, top])
  const yTicks = y.ticks(5)
  const yLabels = formatTicks(yTicks)
  const left = Math.ceil(Math.max(...yLabels.map((label) => estimateTextWidth(label, fontSize)))) + 8
  const right = width - 10
  const x = scaleLinear().domain(paddedDomain(spec.points.map((point) => point.x))).nice(5).range([left, right])
  const xTicks = x.ticks(Math.max(2, Math.min(6, Math.floor((right - left) / 72))))
  const xLabels = formatPlainTicks(xTicks)
  const sizes = spec.points.map((point) => point.size).filter((size) => size !== undefined)
  const radius = sizes.length ? scaleSqrt().domain([0, Math.max(...sizes)]).range([0, width < 480 ? 16 : 24]) : null
  const groups = [...new Set(spec.points.map((point) => point.group).filter(Boolean))]
  const dots = spec.points.map((point, index) => {
    const muted = spec.highlight && point.label !== spec.highlight
    // The parser lets every point have a group or none, so an ungrouped chart uses the first colour.
    const groupIndex = point.group ? groups.indexOf(point.group) : 0
    return {
      key: `${index}`,
      cx: x(point.x),
      cy: y(point.y),
      r: radius && point.size !== undefined ? Math.max(4, radius(point.size)) : 5,
      color: muted ? 'var(--chart-muted)' : `var(--chart-${groupIndex + 1})`,
      patternIndex: groupIndex,
    }
  })
  const pointLabels = []
  if (spec.points.length <= 12) {
    const placed = []
    const order = spec.points.map((_, index) => index).sort((a, b) => Number(spec.points[b].label === spec.highlight) - Number(spec.points[a].label === spec.highlight))
    for (const index of order) {
      const dot = dots[index]
      const text = fitText(spec.points[index].label, 96, fontSize)
      const textWidth = estimateTextWidth(text, fontSize)
      const candidates = [
        { x: dot.cx + dot.r + 4, anchor: 'start', from: dot.cx + dot.r + 4 },
        { x: dot.cx - dot.r - 4, anchor: 'end', from: dot.cx - dot.r - 4 - textWidth },
      ]
      const fit = candidates.find((candidate) => {
        const box = { x1: candidate.from, x2: candidate.from + textWidth, y1: dot.cy - fontSize, y2: dot.cy + fontSize / 2 }
        if (box.x1 < left || box.x2 > right) return false
        return !placed.some((other) => box.x1 < other.x2 && box.x2 > other.x1 && box.y1 < other.y2 && box.y2 > other.y1)
      })
      if (fit) {
        placed.push({ x1: fit.from, x2: fit.from + textWidth, y1: dot.cy - fontSize, y2: dot.cy + fontSize / 2 })
        pointLabels.push({ key: `${index}`, x: fit.x, y: dot.cy + fontSize * 0.35, anchor: fit.anchor, text })
      }
    }
  }
  return {
    kind: 'cartesian',
    axis: 'xy',
    width,
    height,
    grid: yTicks.map((value, index) => ({ key: value, x1: left, x2: right, y1: y(value), y2: y(value), label: yLabels[index], labelX: left - 8, labelY: y(value) + fontSize * 0.35, anchor: 'end' })),
    baseline: null,
    categoryLabels: xTicks.map((value, index) => ({ key: `${value}`, text: xLabels[index], x: x(value), y: bottom + fontSize + 6, anchor: 'middle' })),
    axisTitles: [
      ...(spec.xLabel ? [{ key: 'x', text: fitText(spec.xLabel, right - left, fontSize), x: (left + right) / 2, y: height - 4, anchor: 'middle' }] : []),
      ...(spec.yLabel ? [{ key: 'y', text: fitText(spec.yLabel, right - left, fontSize), x: 0, y: fontSize, anchor: 'start' }] : []),
    ],
    lines: [],
    dots,
    ringed: true,
    bars: [],
    directLabels: pointLabels,
    targets: dots.map((dot, index) => ({ index, cx: dot.cx, cy: dot.cy - dot.r, band: null, guide: null, px: dot.cx, py: dot.cy })),
  }
}

// Each part gets its share of the width, but at least `min`; the width a tiny part gains
// comes out of the larger parts, so the bar never runs past `usable`.
function segmentWidths(values, usable, min) {
  const atMin = new Set()
  for (;;) {
    const free = values.reduce((sum, value, index) => (atMin.has(index) ? sum : sum + value), 0)
    const room = usable - atMin.size * min
    const share = (value) => (free > 0 ? room * (value / free) : 0)
    const next = values.findIndex((value, index) => !atMin.has(index) && share(value) < min)
    if (next < 0) return values.map((value, index) => (atMin.has(index) ? min : share(value)))
    atMin.add(next)
  }
}

function layoutSegmented(spec, { width }) {
  const total = spec.parts.reduce((sum, part) => sum + part.value, 0)
  const usable = width - BAR_GAP * (spec.parts.length - 1)
  const widths = segmentWidths(spec.parts.map((part) => part.value), usable, 2)
  let cursor = 0
  const segments = spec.parts.map((part, index) => {
    const partWidth = widths[index]
    const first = index === 0
    const last = index === spec.parts.length - 1
    const segment = {
      key: `${index}`,
      index,
      x0: cursor,
      x1: cursor + partWidth,
      d: roundedPath(cursor, 0, partWidth, SEGMENT_HEIGHT, {
        tl: first ? CORNER : 0,
        bl: first ? CORNER : 0,
        tr: last ? CORNER : 0,
        br: last ? CORNER : 0,
      }),
      color: `var(--chart-${index + 1})`,
      share: part.value / total,
    }
    cursor += partWidth + BAR_GAP
    return segment
  })
  return {
    kind: 'segmented',
    axis: 'range',
    width,
    height: SEGMENT_HEIGHT,
    segments,
    targets: segments.map((segment) => ({
      index: segment.index,
      x0: segment.x0,
      x1: segment.x1,
      cx: (segment.x0 + segment.x1) / 2,
      // The bar's lower edge, so the tooltip opens below the bar and leaves it visible.
      cy: SEGMENT_HEIGHT,
      band: null,
      guide: null,
    })),
  }
}

// `formatPlainTicks` labels a scatter's x axis, which `format` does not cover.
export function layoutChart(spec, { width, fontSize = 11, formatTicks, formatPlainTicks = formatTicks }) {
  const options = { width: Math.max(160, width), fontSize, formatTicks, formatPlainTicks }
  if (spec.type === 'scatter') return layoutScatter(spec, options)
  if (spec.type === 'segmented') return layoutSegmented(spec, options)
  return shouldLayOutHorizontally(spec, options.width, fontSize)
    ? layoutHorizontal(spec, options)
    : layoutVertical(spec, options)
}

export function pickChartTarget(layout, x, y) {
  const { targets, axis } = layout
  if (!targets?.length) return -1
  if (axis === 'range') {
    const inside = targets.find((target) => x >= target.x0 && x <= target.x1)
    if (inside) return inside.index
  }
  let best = targets[0]
  let bestDistance = Infinity
  for (const target of targets) {
    const distance = axis === 'y'
      ? Math.abs(target.cy - y)
      : axis === 'xy'
        ? Math.hypot(target.px - x, target.py - y)
        : Math.abs(target.cx - x)
    if (distance < bestDistance) {
      best = target
      bestDistance = distance
    }
  }
  return best.index
}

export { LINE_DASHES }
