import React from 'react'
import { useTranslation } from 'react-i18next'
import { parseChartSpec } from '../../../../common/chat/chart-spec.mjs'
import { formatNumber } from '../../../i18n/formatters.mjs'
import { useRendererFormattingLocale } from '../../../i18n/use-formatting-locale.mjs'
import CodeSnippetBlock from '../CodeSnippetBlock.jsx'
import CopyBlockButton from '../CopyBlockButton.jsx'
import DrawingLine from '../DrawingLine.jsx'
import { buildChartTable, chartNumericColumns, chartTableToCsv, createChartFormatters } from './chart-format.mjs'
import ChartFigure from './ChartFigure.jsx'
import { useStillWritten } from './chart-streaming-context.mjs'

const TOGGLE_CLASS_NAME = 'chat-typo-code-label rounded px-1.5 py-0.5 text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary'

function ChartDataTable({ table }) {
  const numericColumns = chartNumericColumns(table)
  return (
    <div className="chart-table-wrap">
      <table className="chart-table">
        <thead>
          <tr>{table.headers.map((header, index) => <th key={`${header}:${index}`} scope="col" data-numeric={index > 0 && numericColumns[index] ? 'true' : undefined}>{header}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => (cellIndex === 0
                ? <th key={cellIndex} scope="row">{cell.text}</th>
                : <td key={cellIndex} data-numeric={cell.numeric ? 'true' : undefined}>{cell.text}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Memoized: the answer around it can still be growing.
const ChartCard = React.memo(function ChartCard({ spec }) {
  const { t } = useTranslation('core')
  const locale = useRendererFormattingLocale()
  const [showData, setShowData] = React.useState(false)
  const titleId = React.useId()
  const formatters = React.useMemo(() => ({
    ...createChartFormatters(spec, (value, options) => formatNumber(value, { locale, ...options })),
    valueLabel: t('chartBlock.columnValue'),
    sizeLabel: t('chartBlock.columnSize'),
    groupLabel: t('chartBlock.columnGroup'),
  }), [spec, locale, t])
  const percent = React.useCallback(
    (share) => formatNumber(share, { locale, style: 'percent', maximumFractionDigits: 1 }),
    [locale],
  )
  const table = React.useMemo(() => buildChartTable(spec, {
    label: t('chartBlock.columnLabel'),
    value: t('chartBlock.columnValue'),
    size: t('chartBlock.columnSize'),
    group: t('chartBlock.columnGroup'),
    change: t('chartBlock.columnChange'),
  }, formatters.exact, formatters.plainExact), [spec, formatters, t])
  const csv = React.useMemo(() => chartTableToCsv(table), [table])
  const heading = spec.title || spec.subtitle
  const name = t('chartBlock.ariaName', { title: heading || table.rows.map((row) => row[0].text).join(', ') })

  return (
    <figure
      role="group"
      aria-labelledby={heading ? titleId : undefined}
      aria-label={heading ? undefined : name}
      className="chart-card group/code-snippet"
      data-chat-render="chart"
      data-chart-type={spec.type}
    >
      <div className="chart-header">
        <figcaption id={titleId} className="min-w-0">
          {spec.title ? <div className="chart-title">{spec.title}</div> : null}
          {spec.subtitle ? <div className="chart-subtitle">{spec.subtitle}</div> : null}
        </figcaption>
        <div className="chart-actions">
          <button type="button" className={TOGGLE_CLASS_NAME} aria-pressed={showData} onClick={() => setShowData((value) => !value)}>
            {showData ? t('chartBlock.showChart') : t('chartBlock.showData')}
          </button>
          <CopyBlockButton
            text={csv}
            variant="ghost"
            idleLabel={t('chartBlock.copyData')}
            copiedLabel={t('chartBlock.copied')}
            failedLabel={t('chartBlock.copyFailed')}
            className="md:opacity-0 md:group-hover/code-snippet:opacity-100 md:group-focus-within/code-snippet:opacity-100 md:transition-opacity"
          />
        </div>
      </div>
      {showData ? <ChartDataTable table={table} /> : (
        <ChartFigure spec={spec} name={name} exploreLabel={t('chartBlock.explore')} formatters={formatters} percent={percent} />
      )}
      {spec.note ? <p className="chart-note">{spec.note}</p> : null}
    </figure>
  )
})

function ChartBlock({ text }) {
  const { t } = useTranslation('core')
  const drawing = useStillWritten(text)
  const source = String(text ?? '')
  const result = React.useMemo(() => (drawing ? null : parseChartSpec(source.trim())), [drawing, source])

  if (drawing) return <DrawingLine label={t('chartBlock.drawing')} />
  if (result.ok) return <ChartCard spec={result.spec} />
  return (
    <div className="flex w-full flex-col gap-1" data-chat-render="chart-invalid">
      <p className="chat-typo-code-label m-0">{t('chartBlock.invalid', { reason: result.field || result.code || 'empty' })}</p>
      <CodeSnippetBlock text={source} language="json" />
    </div>
  )
}

export default React.memo(ChartBlock, (prev, next) => prev.text === next.text)
