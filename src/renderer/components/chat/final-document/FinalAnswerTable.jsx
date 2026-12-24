import React from 'react'
import { useTranslation } from 'react-i18next'
import { prepareMarkdownMath } from '../../../../common/chat/markdown-math.mjs'
import CopyBlockButton from '../CopyBlockButton.jsx'
import Icon from '../../ui/Icon.jsx'
import ExpandedAnswer from './ExpandedAnswer.jsx'
import { tableToTsv } from './table-copy.mjs'
import { AnswerBlockContext } from './answer-block-context.mjs'

export default function FinalAnswerTable({ node, children }) {
  const context = React.useContext(AnswerBlockContext)
  const start = node?.position?.start?.offset
  const block = context?.block
  const source = block?.text.slice(start, node?.position?.end?.offset) || ''
  // The parser reports offsets after math preparation. Only offer a lossless slice.
  const markdown = context?.complete && context.originalSource && prepareMarkdownMath(block.text).text === block.text
    ? source : ''
  return (
    <TableViewport answer={Boolean(context)} copyNode={context?.complete ? node : null} markdown={markdown}>
      {children}
    </TableViewport>
  )
}

function TableCopy({ node, markdown, onOpenChange }) {
  const { t } = useTranslation('core')
  const id = React.useId()
  const [open, setOpen] = React.useState(false)
  const labels = {
    iconOnly: false, variant: 'ghost', className: 'w-full justify-start whitespace-nowrap !text-xs',
    copiedLabel: t('messageActions.copied'), failedLabel: t('messageActions.copyFailed'),
  }
  return (
    <>
      <button type="button" className="answer-action" popoverTarget={id}
        title={t('answerContent.copy')} aria-label={t('answerContent.copy')}>
        <Icon name="copy" size={14} />
      </button>
      <div id={id} popover="auto" className="answer-table-copy"
        onToggle={event => { setOpen(event.newState === 'open'); onOpenChange(event.newState === 'open') }}>
        {markdown && <CopyBlockButton {...labels} text={markdown} idleLabel={t('answerContent.markdown')} />}
        {open && <CopyBlockButton {...labels} text={tableToTsv(node)} idleLabel={t('answerContent.spreadsheet')} />}
      </div>
    </>
  )
}

function TableViewport({ answer, children, copyNode, markdown }) {
  const { t } = useTranslation('core')
  const viewport = React.useRef(null)
  const [height, setHeight] = React.useState(0)
  const savedLeft = React.useRef(0)
  const [edges, setEdges] = React.useState({ left: false, right: false })
  const [menuOpen, setMenuOpen] = React.useState(false)
  const overflow = edges.left || edges.right
  const measure = React.useCallback(() => {
    const node = viewport.current
    if (!node) return
    const max = node.scrollWidth - node.clientWidth
    const offset = max > 0 && getComputedStyle(node).direction === 'rtl' ? max + node.scrollLeft : node.scrollLeft
    const left = offset > 1
    const right = max - offset > 1
    setEdges(prev => prev.left === left && prev.right === right ? prev : { left, right })
  }, [])

  React.useLayoutEffect(() => {
    if (height) return undefined
    if (savedLeft.current) viewport.current.scrollLeft = savedLeft.current
    savedLeft.current = 0
    const observer = new ResizeObserver(measure)
    observer.observe(viewport.current)
    observer.observe(viewport.current.firstElementChild)
    return () => observer.disconnect()
  }, [measure, height])

  const table = <table className="final-answer-table">{children}</table>

  return (
    <div className="final-answer-table-container" data-tools={answer ? '' : undefined} data-menu-open={menuOpen || undefined}>
      {answer && (
        <div className="answer-table-tools">
          {copyNode && <TableCopy node={copyNode} markdown={markdown} onOpenChange={setMenuOpen} />}
          {overflow && (
            <button type="button" className="answer-action" title={t('answerContent.expand')}
              aria-label={t('answerContent.expand')} aria-haspopup="dialog"
              onClick={() => {
                savedLeft.current = viewport.current.scrollLeft
                setHeight(viewport.current.offsetHeight)
              }}>
              <Icon name="arrows-out" size={14} />
            </button>
          )}
        </div>
      )}
      <div className="final-answer-table-frame" data-more-left={edges.left || undefined} data-more-right={edges.right || undefined}>
        <div
          ref={viewport}
          className="final-answer-table-scroll"
          data-final-answer-table-scroll="true"
          role={overflow ? 'region' : undefined}
          aria-label={overflow ? t('answerContent.table') : undefined}
          tabIndex={overflow ? 0 : undefined}
          style={height ? { height } : undefined}
          onScroll={height ? undefined : measure}
        >
          {height ? null : table}
        </div>
      </div>
      {height > 0 && (
        <ExpandedAnswer title={t('answerContent.table')} onClose={() => setHeight(0)}>
          {table}
        </ExpandedAnswer>
      )}
    </div>
  )
}
