import test from 'node:test'
import assert from 'node:assert/strict'
import { CHART_LIMITS, isChartLanguage, parseChartSpec } from '../../src/common/chat/chart-spec.mjs'

const parse = (value) => parseChartSpec(JSON.stringify(value))
const rejected = (value, code, field) => {
  const result = parse(value)
  assert.equal(result.ok, false)
  assert.equal(result.code, code)
  if (field) assert.equal(result.field, field)
}
const line = (overrides = {}) => ({
  type: 'line',
  title: 'Revenue',
  x: [2025, '2026'],
  series: [{ name: 'Base', values: [1, 2] }],
  ...overrides,
})

test('the chart fence is recognised by its language only', () => {
  assert.equal(isChartLanguage('addom-chart'), true)
  assert.equal(isChartLanguage(' ADDOM-CHART '), true)
  assert.equal(isChartLanguage('json'), false)
})

test('every chart type parses to a spec with only known fields', () => {
  const specs = [
    line({ format: 'currency-compact', currency: 'eur', extra: 'ignored', series: [{ name: 'Base', values: [1, null], color: 'red' }] }),
    { type: 'bar', title: 'Delta', x: ['A', 'B'], orientation: 'horizontal', series: [{ name: 'Change', values: [-2, 3] }], highlight: 'Change' },
    { type: 'stacked-bar', title: 'Mix', x: ['Q1'], series: [{ name: 'A', values: [1] }, { name: 'B', values: [2] }] },
    { type: 'scatter', title: 'Growth', xLabel: 'Growth', yLabel: 'Margin', points: [{ label: 'A', x: 1, y: 2, size: 3, group: 'One' }] },
    { type: 'segmented', title: 'Share', parts: [{ label: 'A', value: 60 }, { label: 'B', value: 40 }] },
    { type: 'stats', items: [{ label: 'Market', value: '$8.8B', change: '+4%' }, { label: 'Users', value: 12 }] },
  ]
  for (const source of specs) {
    const result = parse(source)
    assert.equal(result.ok, true, source.type)
    assert.equal(result.spec.type, source.type)
    assert.equal(result.spec.extra, undefined)
  }
  const first = parse(specs[0]).spec
  assert.equal(first.currency, 'EUR')
  assert.deepEqual(first.x, ['2025', '2026'])
  assert.deepEqual(first.series, [{ name: 'Base', values: [1, null] }])
})

test('text that cannot be read as a chart names its reason', () => {
  assert.equal(parseChartSpec('').code, 'empty')
  assert.equal(parseChartSpec('{"type":"line"').code, 'invalid_json')
  assert.equal(parseChartSpec('[1,2]').code, 'not_an_object')
  assert.equal(parseChartSpec(`"${'x'.repeat(CHART_LIMITS.specBytes)}"`).code, 'too_large')
  rejected({ type: 'pie', title: 'Share' }, 'unknown_type', 'type')
})

test('required fields, value types and shapes are enforced without repair', () => {
  rejected(line({ title: ' ' }), 'missing_field', 'title')
  rejected(line({ series: [{ name: 'Base', values: [1] }] }), 'length_mismatch', 'series[0].values')
  rejected(line({ series: [{ name: 'Base', values: ['1', 2] }] }), 'invalid_value', 'series[0].values[0]')
  rejected(line({ series: [{ name: 'Base', values: [null, null] }] }), 'invalid_value', 'series[0].values')
  rejected(line({ series: [{ name: 'A', values: [1, 2] }, { name: 'A', values: [3, 4] }] }), 'duplicate_name', 'series')
  rejected(line({ format: 'usd' }), 'invalid_option', 'format')
  rejected(line({ format: 'currency' }), 'missing_field', 'currency')
  rejected({ type: 'bar', title: 'Gap', x: ['A'], series: [{ name: 'S', values: [null] }] }, 'invalid_value')
  rejected({ type: 'bar', title: 'Way', x: ['A'], orientation: 'diagonal', series: [{ name: 'S', values: [1] }] }, 'invalid_option', 'orientation')
  rejected({ type: 'stacked-bar', title: 'Mix', x: ['A'], series: [{ name: 'S', values: [-1] }] }, 'invalid_value')
  rejected({ type: 'segmented', title: 'One', parts: [{ label: 'A', value: 1 }] }, 'missing_field', 'parts')
  rejected({ type: 'segmented', title: 'Zero', parts: [{ label: 'A', value: 0 }, { label: 'B', value: 1 }] }, 'invalid_value')
  rejected({ type: 'scatter', title: 'Size', points: [{ label: 'A', x: 1, y: 2, size: 0 }] }, 'invalid_value')
})

test('size limits hold for every list and label', () => {
  const many = (count) => Array.from({ length: count }, (_, index) => `C${index}`)
  rejected(line({ title: 'x'.repeat(CHART_LIMITS.title + 1) }), 'text_too_long', 'title')
  rejected(line({ x: ['x'.repeat(CHART_LIMITS.label + 1), 'B'] }), 'text_too_long', 'x[0]')
  rejected(line({ x: many(CHART_LIMITS.categories + 1) }), 'too_many_items', 'x')
  rejected(line({ series: many(CHART_LIMITS.series + 1).map((name) => ({ name, values: [1, 2] })) }), 'too_many_items', 'series')
  rejected(line({
    x: many(CHART_LIMITS.categories),
    series: many(4).map((name) => ({ name, values: Array(CHART_LIMITS.categories).fill(1) })),
  }), 'too_many_items', 'series')
  rejected({ type: 'scatter', title: 'Groups', points: many(4).map((group, x) => ({ label: group, x, y: 1, group })) }, 'too_many_items', 'group')
  rejected({ type: 'scatter', title: 'Mixed', points: [{ label: 'A', x: 1, y: 1, group: 'G' }, { label: 'B', x: 2, y: 2 }] }, 'invalid_value', 'group')
  // Values too large to add up are refused, wherever they appear.
  rejected({ type: 'stacked-bar', title: 'Huge', x: ['a'], series: [{ name: 'A', values: [1e308] }, { name: 'B', values: [1e308] }] }, 'invalid_value', 'series[0].values[0]')
  rejected({ type: 'segmented', title: 'Huge', parts: [{ label: 'A', value: 1e308 }, { label: 'B', value: 1 }] }, 'invalid_value', 'parts[0].value')
  rejected({ type: 'scatter', title: 'Huge', points: [{ label: 'A', x: -1e16, y: 1 }] }, 'invalid_value', 'points[0].x')
  rejected({ type: 'stats', items: many(CHART_LIMITS.statItems + 1).map((label) => ({ label, value: 1 })) }, 'too_many_items', 'items')
})

test('a highlight that names nothing is left out', () => {
  assert.equal(parse(line({ highlight: 'Missing' })).spec.highlight, undefined)
  assert.equal(parse(line({ highlight: 'Base' })).spec.highlight, 'Base')
})
