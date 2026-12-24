import React from 'react'
import { useTranslation } from 'react-i18next'
import { buildMockupDocument, readMockup } from '../../../../common/chat/mockup-spec.mjs'
import useAppStore from '../../../store/useAppStore.js'
import Icon from '../../ui/Icon.jsx'
import CodeSnippetBlock from '../CodeSnippetBlock.jsx'
import CopyBlockButton from '../CopyBlockButton.jsx'
import { ChartStreamingContext } from '../charts/chart-streaming-context.mjs'
import { openMockupInAddomBrowser } from '../file-open-actions.mjs'
import MockupFrame from './MockupFrame.jsx'
import { readMockupTheme } from './mockup-theme.mjs'

const BUTTON_CLASS_NAME = 'chat-typo-code-label flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary disabled:pointer-events-none disabled:opacity-60'
const START_HEIGHT = 200
// The text after a mockup keeps arriving once the mockup is whole; it runs when its own text rests.
const SETTLE_MS = 700
// Each live mockup is a process of its own, so only those near the view run. The scroll margin covers
// the chat's own scroll area, which the root margin does not.
const NEAR_VIEW = '1500px 0px'

function useSettled(value, streaming) {
  const [settled, setSettled] = React.useState(streaming ? null : value)
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(value), streaming ? SETTLE_MS : 0)
    return () => clearTimeout(timer)
  }, [value, streaming])
  return settled === value
}

function useNearView(ref) {
  const [near, setNear] = React.useState(false)
  React.useEffect(() => {
    if (!ref.current) return undefined
    const observer = new IntersectionObserver((entries) => setNear(entries.at(-1).isIntersecting), { rootMargin: NEAR_VIEW, scrollMargin: NEAR_VIEW })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref])
  return near
}

function MockupBlock({ text }) {
  const { t } = useTranslation('core')
  const streaming = React.useContext(ChartStreamingContext)
  const threadId = useAppStore((s) => s.activeThreadId) || ''
  const source = String(text ?? '')
  const mockup = React.useMemo(() => readMockup(source), [source])
  const settled = useSettled(source, streaming)
  const cardRef = React.useRef(null)
  const near = useNearView(cardRef)
  const [showCode, setShowCode] = React.useState(false)
  const [stuckSource, setStuckSource] = React.useState(null)
  const [height, setHeight] = React.useState(START_HEIGHT)
  // 0 is the chat's full width, until the mockup says it draws in less.
  const [width, setWidth] = React.useState(0)
  const reportStuck = React.useCallback(() => setStuckSource(source), [source])

  const title = mockup.title || t('mockupBlock.untitled')
  const stuck = stuckSource === source
  const openLabel = t('chat.fileOpen.browser')
  let body = null
  if (showCode || mockup.tooLong) {
    body = <CodeSnippetBlock text={mockup.html} language="html" />
  } else if (stuck) {
    body = (
      <div className="mockup-note" role="status">
        {t('mockupBlock.stuck')}
        <button type="button" className={BUTTON_CLASS_NAME} onClick={() => setStuckSource(null)}>{t('mockupBlock.runAgain')}</button>
      </div>
    )
  } else if (!mockup.page && settled && near && !mockup.empty) {
    body = <MockupFrame key={source} html={mockup.html} title={title} height={height} onHeight={setHeight} onWidth={setWidth} onStuck={reportStuck} />
  } else if (!mockup.page) {
    body = <div className="mockup-note" style={{ height }} role="status">{settled ? null : t('mockupBlock.drawing')}</div>
  }

  return (
    <figure ref={cardRef} role="group" aria-label={title} className="mockup-card" data-chat-render="mockup" style={width && !showCode ? { width: 'fit-content', minWidth: `min(100%, max(${width + 2}px, 20rem))` } : undefined}>
      <div className="mockup-header">
        <figcaption className="mockup-title" title={title}>{title}</figcaption>
        <button type="button" className={BUTTON_CLASS_NAME} aria-pressed={showCode} onClick={() => setShowCode((value) => !value)}>
          {showCode ? t('mockupBlock.showMockup') : t('mockupBlock.showCode')}
        </button>
        <CopyBlockButton
          text={mockup.html}
          variant="ghost"
          idleLabel={t('mockupBlock.copyCode')}
          copiedLabel={t('chartBlock.copied')}
          failedLabel={t('chartBlock.copyFailed')}
        />
        <button
          type="button"
          className={BUTTON_CLASS_NAME}
          disabled={!settled || mockup.empty || mockup.tooLong}
          aria-label={openLabel}
          title={openLabel}
          onClick={() => openMockupInAddomBrowser(threadId, buildMockupDocument(mockup.html, { theme: readMockupTheme() }))}
        >
          <Icon name="globe" size={14} />
          {mockup.page ? (settled ? openLabel : t('mockupBlock.drawing')) : null}
        </button>
      </div>
      {body}
    </figure>
  )
}

export default React.memo(MockupBlock, (prev, next) => prev.text === next.text)
