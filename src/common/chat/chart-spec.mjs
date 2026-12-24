// The chart a model writes in an `addom-chart` fence is untrusted data. This module turns it into a
// clean spec holding only known fields, or names why it cannot be drawn. Values are never repaired.

export const CHART_FENCE_LANGUAGE = 'addom-chart'

export const CHART_LIMITS = Object.freeze({
  specBytes: 16 * 1024,
  series: 8,
  categories: 60,
  points: 200,
  scatterGroups: 3,
  segmentedParts: 6,
  statItems: 6,
  label: 80,
  title: 120,
  note: 240,
  // Larger values overflow sums and spans to Infinity; eight series of this size still add up.
  magnitude: 1e15,
})

export const CHART_TYPES = Object.freeze(['line', 'bar', 'stacked-bar', 'scatter', 'segmented', 'stats'])
export const CHART_FORMATS = Object.freeze(['number', 'compact', 'percent', 'currency', 'currency-compact'])
const CHART_ORIENTATIONS = Object.freeze(['vertical', 'horizontal'])

class ChartSpecError extends Error {
  constructor(code, field = '') {
    super(code)
    this.code = code
    this.field = field
  }
}

const fail = (code, field = '') => { throw new ChartSpecError(code, field) }
const isRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value)

export function isChartLanguage(language = '') {
  return String(language || '').trim().toLowerCase() === CHART_FENCE_LANGUAGE
}

function readText(value, field, { required = false, max = CHART_LIMITS.label } = {}) {
  if (value === undefined || value === null) {
    if (required) fail('missing_field', field)
    return ''
  }
  if (typeof value !== 'string') fail('invalid_field', field)
  const text = value.trim()
  if (!text && required) fail('missing_field', field)
  if (text.length > max) fail('text_too_long', field)
  return text
}

// A category or point name. Years often arrive as numbers, and writing them as text changes nothing.
function readLabel(value, field) {
  return readText(isFiniteNumber(value) ? String(value) : value, field, { required: true })
}

function readList(value, field, max, min = 1) {
  if (!Array.isArray(value) || value.length < min) fail('missing_field', field)
  if (value.length > max) fail('too_many_items', field)
  return value
}

function readNumber(value, field) {
  if (!isFiniteNumber(value) || Math.abs(value) > CHART_LIMITS.magnitude) fail('invalid_value', field)
  return value
}

function readCommon(source) {
  const format = source.format === undefined || source.format === null ? 'number' : source.format
  if (!CHART_FORMATS.includes(format)) fail('invalid_option', 'format')
  const spec = {
    type: source.type,
    title: readText(source.title, 'title', { required: source.type !== 'stats', max: CHART_LIMITS.title }),
    subtitle: readText(source.subtitle, 'subtitle', { max: CHART_LIMITS.title }),
    format,
    note: readText(source.note, 'note', { max: CHART_LIMITS.note }),
  }
  if (format.startsWith('currency')) {
    // Assuming a currency would state a money value the model never gave.
    if (typeof source.currency !== 'string' || !/^[A-Za-z]{3}$/.test(source.currency)) fail('missing_field', 'currency')
    spec.currency = source.currency.toUpperCase()
  }
  return spec
}

function readSeriesChart(source, spec) {
  const x = readList(source.x, 'x', CHART_LIMITS.categories).map((value, index) => readLabel(value, `x[${index}]`))
  const rawSeries = readList(source.series, 'series', CHART_LIMITS.series)
  let points = 0
  const series = rawSeries.map((entry, seriesIndex) => {
    const field = `series[${seriesIndex}]`
    if (!isRecord(entry)) fail('invalid_field', field)
    const name = readText(entry.name, `${field}.name`, { required: true })
    if (!Array.isArray(entry.values)) fail('missing_field', `${field}.values`)
    if (entry.values.length !== x.length) fail('length_mismatch', `${field}.values`)
    points += entry.values.length
    const values = entry.values.map((value, index) => {
      const valueField = `${field}.values[${index}]`
      if (value === null && spec.type === 'line') return null
      const number = readNumber(value, valueField)
      if (spec.type === 'stacked-bar' && number < 0) fail('invalid_value', valueField)
      return number
    })
    if (!values.some((value) => value !== null)) fail('invalid_value', `${field}.values`)
    return { name, values }
  })
  if (new Set(series.map((entry) => entry.name)).size !== series.length) fail('duplicate_name', 'series')
  if (points > CHART_LIMITS.points) fail('too_many_items', 'series')
  const next = { ...spec, x, series }
  if (spec.type !== 'line' && source.orientation !== undefined && source.orientation !== null) {
    if (!CHART_ORIENTATIONS.includes(source.orientation)) fail('invalid_option', 'orientation')
    next.orientation = source.orientation
  }
  const highlight = typeof source.highlight === 'string' ? source.highlight.trim() : ''
  if (highlight && series.some((entry) => entry.name === highlight)) next.highlight = highlight
  return next
}

function readScatter(source, spec) {
  const points = readList(source.points, 'points', CHART_LIMITS.points).map((entry, index) => {
    const field = `points[${index}]`
    if (!isRecord(entry)) fail('invalid_field', field)
    const point = {
      label: readLabel(entry.label, `${field}.label`),
      x: readNumber(entry.x, `${field}.x`),
      y: readNumber(entry.y, `${field}.y`),
    }
    if (entry.size !== undefined && entry.size !== null) {
      point.size = readNumber(entry.size, `${field}.size`)
      if (point.size <= 0) fail('invalid_value', `${field}.size`)
    }
    const group = readText(entry.group, `${field}.group`)
    if (group) point.group = group
    return point
  })
  if (new Set(points.map((point) => point.group).filter(Boolean)).size > CHART_LIMITS.scatterGroups) fail('too_many_items', 'group')
  // Every point has a group or none does: an ungrouped point beside groups would wear a colour the legend cannot name.
  const grouped = points.filter((point) => point.group).length
  if (grouped > 0 && grouped < points.length) fail('invalid_value', 'group')
  const next = {
    ...spec,
    points,
    xLabel: readText(source.xLabel, 'xLabel'),
    yLabel: readText(source.yLabel, 'yLabel'),
  }
  const highlight = typeof source.highlight === 'string' ? source.highlight.trim() : ''
  if (highlight && points.some((point) => point.label === highlight)) next.highlight = highlight
  return next
}

function readSegmented(source, spec) {
  const parts = readList(source.parts, 'parts', CHART_LIMITS.segmentedParts, 2).map((entry, index) => {
    const field = `parts[${index}]`
    if (!isRecord(entry)) fail('invalid_field', field)
    const value = readNumber(entry.value, `${field}.value`)
    if (value <= 0) fail('invalid_value', `${field}.value`)
    return { label: readLabel(entry.label, `${field}.label`), value }
  })
  if (new Set(parts.map((part) => part.label)).size !== parts.length) fail('duplicate_name', 'parts')
  return { ...spec, parts }
}

function readStatText(value, field, required) {
  if (isFiniteNumber(value)) return value
  return readText(value, field, { required })
}

function readStats(source, spec) {
  const items = readList(source.items, 'items', CHART_LIMITS.statItems).map((entry, index) => {
    const field = `items[${index}]`
    if (!isRecord(entry)) fail('invalid_field', field)
    const item = {
      label: readLabel(entry.label, `${field}.label`),
      value: readStatText(entry.value, `${field}.value`, true),
    }
    const change = readStatText(entry.change, `${field}.change`, false)
    if (change !== '') item.change = change
    return item
  })
  return { ...spec, items }
}

export function parseChartSpec(text = '') {
  try {
    const source = String(text ?? '').trim()
    if (!source) fail('empty')
    if (new TextEncoder().encode(source).length > CHART_LIMITS.specBytes) fail('too_large')
    let parsed
    try {
      parsed = JSON.parse(source)
    } catch {
      fail('invalid_json')
    }
    if (!isRecord(parsed)) fail('not_an_object')
    if (!CHART_TYPES.includes(parsed.type)) fail('unknown_type', 'type')
    const common = readCommon(parsed)
    if (parsed.type === 'scatter') return { ok: true, spec: readScatter(parsed, common) }
    if (parsed.type === 'segmented') return { ok: true, spec: readSegmented(parsed, common) }
    if (parsed.type === 'stats') return { ok: true, spec: readStats(parsed, common) }
    return { ok: true, spec: readSeriesChart(parsed, common) }
  } catch (error) {
    if (error instanceof ChartSpecError) return { ok: false, code: error.code, field: error.field }
    throw error
  }
}
