import assert from 'node:assert/strict'
import test from 'node:test'
import { parseChartSpec } from '../../src/common/chat/chart-spec.mjs'
import {
  buildChartTable,
  chartNumericColumns,
  chartTableToCsv,
  createChartFormatters,
} from '../../src/renderer/components/chat/charts/chart-format.mjs'
import {
  fitText,
  layoutChart,
  pickChartTarget,
  roundedPath,
} from '../../src/renderer/components/chat/charts/chart-geometry.mjs'

const formatNumber = (value, options) => new Intl.NumberFormat('en-US', options).format(value)
const LABELS = { label: 'Label', value: 'Value', size: 'Size', group: 'Group', change: 'Change' }
const specOf = (source) => {
  const result = parseChartSpec(JSON.stringify(source))
  assert.equal(result.ok, true)
  return result.spec
}
const layout = (spec, width = 640) => layoutChart(spec, {
  width,
  formatTicks: createChartFormatters(spec, formatNumber).ticks,
})
const numbersIn = (d) => (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number)

test('the chart guide loads on demand, in every mode, without an approval', async () => {
  const { DEFERRED_TOOL_FAMILIES } = await import('../../src/main/chat/deferred-tool-surface.mjs')
  const { resolveModeCapability } = await import('../../src/main/chat/turn-mode.mjs')
  const { chartGuide } = await import('../../src/main/tools/chart-guide.mjs')
  assert.ok(DEFERRED_TOOL_FAMILIES.some((family) => family.tools.includes('chart_guide')))
  for (const mode of ['execute', 'plan', 'thinking']) assert.equal(resolveModeCapability('chart_guide', mode).allowed, true)
  assert.match(chartGuide().guide, /addom-chart/)
})

test('values keep their exact text and percent means what the model wrote', () => {
  const percent = createChartFormatters({ format: 'percent' }, formatNumber)
  assert.equal(percent.exact(12), '12%')
  assert.equal(percent.exact(2.1), '2.1%')
  const money = createChartFormatters({ format: 'currency-compact', currency: 'EUR' }, formatNumber)
  assert.equal(money.exact(1250000), '€1,250,000')
  assert.equal(money.exact(1.5), '€1.50')
  assert.equal(createChartFormatters({ format: 'number' }, formatNumber).exact(0.00012), '0.00012')
  assert.equal(createChartFormatters({ format: 'number' }, formatNumber).exact(null), '–')
})

test('axis ticks never round a tick to a different value', () => {
  const { ticks } = createChartFormatters({ format: 'number' }, formatNumber)
  assert.deepEqual(ticks([0, 1250, 2500]), ['0', '1,250', '2,500'])
  assert.deepEqual(ticks([10000, 10500, 11000]), ['10K', '10.5K', '11K'])
  assert.deepEqual(ticks([0, 0.001, 0.002]), ['0', '0.001', '0.002'])
})

test('CSV quotes cells, keeps real negatives and neutralizes model-written formulas', () => {
  const spec = specOf({
    type: 'bar',
    title: 'T',
    x: ['=HYPERLINK("http://x")', '+1', '＠cmd', 'Plain, "quoted"'],
    series: [{ name: '-Risk', values: [-4, 2, 3, 4] }],
  })
  const { exact } = createChartFormatters(spec, formatNumber)
  const lines = chartTableToCsv(buildChartTable(spec, LABELS, exact)).split('\r\n')
  assert.equal(lines[0], '"Label","\t-Risk"')
  assert.equal(lines[1], '"\t=HYPERLINK(""http://x"")","-4"')
  assert.equal(lines[2], '"\t+1","2"')
  assert.equal(lines[3], '"\t＠cmd","3"')
  assert.equal(lines[4], '"Plain, ""quoted""","4"')
})

test('stat text that starts like a formula is neutralized in CSV', () => {
  const spec = specOf({ type: 'stats', items: [{ label: 'Churn', value: '-2%', change: 3 }] })
  const { exact } = createChartFormatters(spec, formatNumber)
  const lines = chartTableToCsv(buildChartTable(spec, LABELS, exact)).split('\r\n')
  assert.equal(lines[1], '"Churn","\t-2%","3"')
})

test('table headers line up with numeric columns only', () => {
  const table = {
    headers: ['Label', 'Sales', 'Group'],
    rows: [[{ text: 'A' }, { text: '1', numeric: true }, { text: 'x' }], [{ text: 'B' }, { text: '', numeric: false }, { text: 'y' }]],
  }
  assert.deepEqual(chartNumericColumns(table), [false, true, false])
})

test('bars keep their series texture, whatever the sign or stacking', () => {
  for (const type of ['bar', 'stacked-bar']) {
    const spec = specOf({ type, title: 'T', x: ['A', 'B'], series: [{ name: 'One', values: [1, 2] }, { name: 'Two', values: [3, 4] }] })
    assert.deepEqual([...new Set(layout(spec).bars.map((bar) => bar.patternIndex))].sort(), [0, 1])
  }
})

test('a rounded path keeps square corners unless named', () => {
  assert.equal(roundedPath(0, 0, 10, 10), 'M0,0H10V10H0V0Z')
  assert.match(roundedPath(0, 0, 10, 10, { tl: 4, tr: 4 }), /A4,4/)
})

test('fitText shortens only text that does not fit', () => {
  assert.equal(fitText('Short', 200), 'Short')
  assert.ok(fitText('A very long category label for a chart', 60).endsWith('…'))
})

test('bars start at the zero baseline, with negatives on the other side', () => {
  const spec = specOf({ type: 'bar', title: 'T', x: ['A', 'B'], series: [{ name: 'S', values: [10, -5] }] })
  const drawn = layout(spec)
  assert.equal(drawn.axis, 'x')
  const zero = drawn.baseline.y1
  const [up, down] = drawn.bars
  const verticals = (d) => [...d.matchAll(/V(-?\d+(?:\.\d+)?)/g)].map((match) => Number(match[1]))
  const startY = (d) => Number(/^M[^,]+,(-?\d+(?:\.\d+)?)/.exec(d)[1])
  assert.ok(Math.abs(Math.max(...verticals(up.d)) - zero) < 0.001)
  assert.ok(startY(up.d) < zero)
  assert.ok(Math.abs(startY(down.d) - zero) < 0.001)
  assert.ok(Math.max(...verticals(down.d)) > zero)
  assert.equal(up.color, 'var(--chart-positive)')
  assert.equal(down.color, 'var(--chart-negative)')
})

test('long category names move bars to horizontal and an explicit orientation wins', () => {
  const x = ['A rather long category name', 'Another long category name', 'A third long category name', 'A fourth long category name']
  const series = [{ name: 'S', values: [1, 2, 3, 4] }]
  assert.equal(layout(specOf({ type: 'bar', title: 'T', x, series }), 360).axis, 'y')
  assert.equal(layout(specOf({ type: 'bar', title: 'T', x, series, orientation: 'vertical' }), 360).axis, 'x')
})

test('a line keeps gaps and draws a lone point as a dot', () => {
  const spec = specOf({ type: 'line', title: 'T', x: ['A', 'B', 'C', 'D'], series: [{ name: 'S', values: [1, null, 3, 4] }] })
  const drawn = layout(spec)
  assert.equal((drawn.lines[0].d.match(/M/g) || []).length, 2)
  assert.equal(drawn.dots.length, 3)
})

test('every mark stays inside the chart at phone width', () => {
  const spec = specOf({
    type: 'stacked-bar',
    title: 'T',
    x: ['Q1', 'Q2', 'Q3'],
    series: [{ name: 'A', values: [40, 45, 50] }, { name: 'B', values: [30, 38, 44] }],
  })
  const drawn = layout(spec, 300)
  for (const bar of drawn.bars) {
    const coords = numbersIn(bar.d)
    assert.ok(coords.every((value) => value >= 0 && value <= Math.max(drawn.width, drawn.height)), bar.d)
  }
})

test('segments share the width and pointer picks the part under it', () => {
  const spec = specOf({ type: 'segmented', title: 'T', parts: [{ label: 'A', value: 75 }, { label: 'B', value: 25 }] })
  const drawn = layout(spec, 402)
  assert.equal(Math.round(drawn.segments[0].x1), 300)
  assert.equal(pickChartTarget(drawn, 10, 5), 0)
  assert.equal(pickChartTarget(drawn, 390, 5), 1)
})

test('scatter picks the nearest point', () => {
  const spec = specOf({ type: 'scatter', title: 'T', points: [{ label: 'A', x: 1, y: 1 }, { label: 'B', x: 9, y: 9 }] })
  const drawn = layout(spec)
  const b = drawn.targets[1]
  assert.equal(pickChartTarget(drawn, b.px + 2, b.py + 2), 1)
})

test('a horizontal stack points its tooltip at the end of the stack', () => {
  const spec = specOf({
    type: 'stacked-bar',
    title: 'T',
    orientation: 'horizontal',
    x: ['North', 'South'],
    series: [{ name: 'A', values: [30, 10] }, { name: 'B', values: [30, 10] }],
  })
  const drawn = layout(spec)
  const ends = drawn.bars.filter((bar) => bar.key.endsWith(':0')).map((bar) => Math.max(...numbersIn(bar.d).filter((_, index) => index % 2 === 0)))
  assert.ok(Math.abs(drawn.targets[0].cx - Math.max(...ends)) < 1, `${drawn.targets[0].cx} vs ${Math.max(...ends)}`)
})

test('tiny segments keep a visible width without running past the bar, and the tooltip opens below it', () => {
  const spec = specOf({
    type: 'segmented',
    title: 'T',
    parts: [{ label: 'A', value: 1000 }, { label: 'B', value: 1 }, { label: 'C', value: 1 }, { label: 'D', value: 1 }],
  })
  const drawn = layout(spec, 200)
  assert.ok(drawn.segments.every((segment) => segment.x1 - segment.x0 >= 2 - 1e-9))
  assert.ok(drawn.segments.at(-1).x1 <= drawn.width + 1e-9, `${drawn.segments.at(-1).x1}`)
  assert.ok(drawn.targets.every((target) => target.cy >= drawn.height))
})

test('a scatter format covers y only, and a highlighted point keeps its group colour', () => {
  const spec = specOf({
    type: 'scatter',
    title: 'T',
    format: 'currency',
    currency: 'USD',
    points: [{ label: 'A', x: 120, y: 5, size: 3, group: 'G' }, { label: 'B', x: 80, y: 7, size: 4, group: 'H' }],
  })
  const formatters = createChartFormatters(spec, formatNumber)
  assert.equal(formatters.exact(5), '$5')
  assert.equal(formatters.plainExact(120), '120')
  const row = buildChartTable(spec, LABELS, formatters.exact, formatters.plainExact).rows[0].map((cell) => cell.text)
  assert.deepEqual(row.slice(0, 4), ['A', '120', '$5', '3'])
  const drawn = layoutChart(spec, { width: 640, formatTicks: formatters.ticks, formatPlainTicks: formatters.plainTicks })
  assert.ok(drawn.categoryLabels.every((label) => !label.text.includes('$')))
  assert.equal(drawn.dots[0].color, 'var(--chart-1)')
  assert.equal(drawn.dots[1].color, 'var(--chart-2)')
  const highlighted = specOf({ ...spec, highlight: 'B' })
  const shown = layoutChart(highlighted, { width: 640, formatTicks: formatters.ticks })
  assert.deepEqual(shown.dots.map((dot) => dot.color), ['var(--chart-muted)', 'var(--chart-2)'])
})
