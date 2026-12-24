// Value text, data table and CSV for a validated chart spec. `formatNumber` comes from the app's locale formatter.

const SPREADSHEET_FORMULA_START = /^[=+\-@\t\r\n＝＋－＠]/

function exactOptions(spec, value) {
  if (spec.format === 'percent') return { style: 'percent', maximumFractionDigits: 6 }
  if (spec.format.startsWith('currency')) {
    const whole = Number.isInteger(value)
    return {
      style: 'currency',
      currency: spec.currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 6,
    }
  }
  return { maximumFractionDigits: 10 }
}

const scaled = (spec, value) => (spec.format === 'percent' ? value / 100 : value)

// The fewest significant digits that still state every tick truthfully.
function tickDigits(values) {
  const largest = Math.max(...values.map((value) => Math.abs(value)), 0)
  const tolerance = largest * 1e-9
  for (let digits = 1; digits < 8; digits += 1) {
    if (values.every((value) => Math.abs(Number(value.toPrecision(digits)) - value) <= tolerance)) return digits
  }
  return 8
}

// A scatter's x and size measure other things than y, so `format` covers y only and they
// use `plainExact` and `plainTicks`. Other charts have one value axis and the two pairs match.
export function createChartFormatters(spec, formatNumber) {
  const main = createFormatters(spec, formatNumber)
  const plain = spec.type === 'scatter' ? createFormatters({ format: 'number' }, formatNumber) : main
  return { exact: main.exact, ticks: main.ticks, plainExact: plain.exact, plainTicks: plain.ticks }
}

function createFormatters(spec, formatNumber) {
  const exact = (value) => {
    if (value === null || value === undefined) return '–'
    return formatNumber(scaled(spec, value), exactOptions(spec, value))
  }
  const ticks = (values) => {
    if (values.length === 0) return []
    const largest = Math.max(...values.map((value) => Math.abs(value)))
    const compact = spec.format.endsWith('compact') || largest >= 10000
    const digits = tickDigits(values)
    const options = {
      ...(compact ? { notation: 'compact' } : {}),
      ...(spec.format === 'percent' ? { style: 'percent' } : {}),
      ...(spec.format.startsWith('currency') ? { style: 'currency', currency: spec.currency } : {}),
      minimumFractionDigits: 0,
      maximumSignificantDigits: digits,
    }
    return values.map((value) => formatNumber(scaled(spec, value), options))
  }
  return { exact, ticks }
}

const textCell = (text) => ({ text: String(text), csv: String(text), numeric: false })
const numberCell = (value, exact) => ({
  text: exact(value),
  csv: value === null || value === undefined ? '' : value,
  numeric: true,
})
const statCell = (value, exact) => (typeof value === 'number' ? numberCell(value, exact) : textCell(value ?? ''))

export function buildChartTable(spec, labels, exact, plainExact = exact) {
  if (spec.series) {
    return {
      headers: [labels.label, ...spec.series.map((entry) => entry.name)],
      rows: spec.x.map((name, index) => [
        textCell(name),
        ...spec.series.map((entry) => numberCell(entry.values[index], exact)),
      ]),
    }
  }
  if (spec.points) {
    const hasSize = spec.points.some((point) => point.size !== undefined)
    const hasGroup = spec.points.some((point) => point.group)
    return {
      headers: [
        labels.label,
        spec.xLabel || 'X',
        spec.yLabel || 'Y',
        ...(hasSize ? [labels.size] : []),
        ...(hasGroup ? [labels.group] : []),
      ],
      rows: spec.points.map((point) => [
        textCell(point.label),
        numberCell(point.x, plainExact),
        numberCell(point.y, exact),
        ...(hasSize ? [numberCell(point.size, plainExact)] : []),
        ...(hasGroup ? [textCell(point.group || '')] : []),
      ]),
    }
  }
  if (spec.parts) {
    return {
      headers: [labels.label, labels.value],
      rows: spec.parts.map((part) => [textCell(part.label), numberCell(part.value, exact)]),
    }
  }
  const hasChange = spec.items.some((item) => item.change !== undefined)
  return {
    headers: [labels.label, labels.value, ...(hasChange ? [labels.change] : [])],
    rows: spec.items.map((item) => [
      textCell(item.label),
      statCell(item.value, exact),
      ...(hasChange ? [statCell(item.change, exact)] : []),
    ]),
  }
}

function csvField(cell) {
  const raw = String(cell.csv ?? '')
  // A real number keeps its sign. Model-written text must not run as a spreadsheet formula.
  const safe = typeof cell.csv !== 'number' && SPREADSHEET_FORMULA_START.test(raw) ? `\t${raw}` : raw
  return `"${safe.replaceAll('"', '""')}"`
}

// A column is numeric when any of its cells is, so its header can line up with the values.
export function chartNumericColumns(table) {
  return table.headers.map((_, column) => table.rows.some((row) => row[column]?.numeric))
}

export function chartTableToCsv(table) {
  const header = table.headers.map((text) => csvField({ csv: String(text) }))
  return [header, ...table.rows.map((row) => row.map(csvField))].map((row) => row.join(',')).join('\r\n')
}
