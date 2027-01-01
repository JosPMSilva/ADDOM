import React from 'react'
import { useTranslation } from 'react-i18next'
import { buildMockupDocument, readMockup } from '../../../../common/chat/mockup-spec.mjs'
import useAppStore from '../../../store/useAppStore.js'
import Icon from '../../ui/Icon.jsx'
import CodeSnippetBlock from '../CodeSnippetBlock.jsx'
import CopyBlockButton from '../CopyBlockButton.jsx'
import DrawingLine from '../DrawingLine.jsx'
import { useStillWritten } from '../charts/chart-streaming-context.mjs'
import { openMockupInAddomBrowser } from '../file-open-actions.mjs'
import MockupFrame from './MockupFrame.jsx'
import { withProjectFiles } from './mockup-project-files.mjs'
import { readMockupTheme } from './mockup-theme.mjs'

const BUTTON_CLASS_NAME = 'chat-typo-code-label inline-flex shrink-0 items-center justify-center gap-1 rounded-md h-7 min-w-7 px-1.5 text-text-tertiary transition-colors hover:bg-surface-panel hover:text-text-primary disabled:pointer-events-none disabled:opacity-60'
const START_HEIGHT = 200
// A page is first laid out in a window of this height.
const PAGE_START_HEIGHT = 800
const MIN_HEIGHT = 48
const MAX_HEIGHT = 900
// Each live mockup is a process of its own, so only those near the view run. The scroll margin covers
// the chat's own scroll area, which the root margin does not.
const NEAR_VIEW = '1500px 0px'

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

/** The width the card may take, for a page that is drawn smaller to fit it. */
function useRoom(ref, measured) {
  const [room, setRoom] = React.useState(0)
  React.useLayoutEffect(() => {
    const parent = ref.current?.parentElement
    if (!measured || !parent) return undefined
    const observer = new ResizeObserver((entries) => setRoom(entries.at(-1).contentRect.width))
    observer.observe(parent)
    return () => observer.disconnect()
  }, [ref, measured])
  return room
}

function watchViewport(onChange) {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

const windowHeight = () => window.innerHeight
const foldedHeight = (view) => Math.min(264, Math.max(170, Math.round(view * 0.32)))
// Folding one that is only a little taller would hide half a design to save a few lines.
const tallHeight = (view) => Math.round(view * 0.55)

function MockupPreview({ height, near, scale, ...frameProps }) {
  const { t } = useTranslation('core')
  const view = React.useSyncExternalStore(watchViewport, windowHeight, () => PAGE_START_HEIGHT)
  const [expanded, setExpanded] = React.useState(false)
  const shown = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(height * scale)))
  const tall = shown > tallHeight(view)
  const clipped = tall && !expanded
  // Clip the wrapper so unfolding doesn't resize or restart the live document.
  return (
    <>
      <div className="mockup-preview" data-clipped={clipped} style={{ height: clipped ? foldedHeight(view) : shown }}>
        {near
          ? <MockupFrame {...frameProps} height={shown / scale} scale={scale} clipped={clipped} />
          : <div className="mockup-note" style={{ height: shown }} />}
      </div>
      {tall && (
        <button type="button" className="mockup-expand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? t('chat.userMessage.showLess') : t('mockupBlock.showFull')}
          <Icon name={expanded ? 'caret-up' : 'caret-down'} size={13} />
        </button>
      )}
    </>
  )
}

// Memoized: the answer around it can still be growing.
const MockupCard = React.memo(function MockupCard({ source }) {
  const { t } = useTranslation('core')
  const threadId = useAppStore((s) => s.activeThreadId) || ''
  const projectFolder = useAppStore((s) => s.projectFolder) || ''
  const mockup = React.useMemo(() => readMockup(source), [source])
  const cardRef = React.useRef(null)
  const near = useNearView(cardRef)
  const [folded, setFolded] = React.useState(false)
  const [showCode, setShowCode] = React.useState(false)
  const [stuckSource, setStuckSource] = React.useState(null)
  const [height, setHeight] = React.useState(mockup.page ? PAGE_START_HEIGHT : START_HEIGHT)
  // 0 is the chat's full width, or a page's own, until the mockup says it draws in less.
  const [width, setWidth] = React.useState(0)
  const room = useRoom(cardRef, mockup.page)
  const pageWidth = mockup.page ? width || mockup.pageWidth : 0
  const scale = room && pageWidth > room ? room / pageWidth : 1
  const reportStuck = React.useCallback(() => setStuckSource(source), [source])

  const title = mockup.title || t('mockupBlock.untitled')
  const stuck = stuckSource === source
  const openLabel = t('chat.fileOpen.browser')
  const codeLabel = showCode ? t('mockupBlock.showMockup') : t('mockupBlock.showCode')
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
  } else if (!mockup.empty) {
    body = (
      <MockupPreview
        key={source}
        near={near}
        html={mockup.html}
        projectFolder={projectFolder}
        threadId={threadId}
        title={title}
        height={height}
        pageWidth={pageWidth}
        scale={scale}
        onHeight={setHeight}
        onWidth={setWidth}
        onStuck={reportStuck}
      />
    )
  }

  return (
    <figure ref={cardRef} role="group" aria-label={title} className="mockup-card" data-chat-render="mockup" style={width && scale === 1 && !showCode ? { width: 'fit-content', minWidth: `min(100%, max(${width}px, 20rem))` } : undefined}>
      <figcaption className="mockup-header">
        {body ? (
          <button type="button" className="mockup-title" title={title} aria-expanded={!folded} onClick={() => setFolded(!folded)}>
            <Icon name={folded ? 'caret-right' : 'caret-down'} size={14} />
            <span>{title}</span>
          </button>
        ) : <span className="mockup-title" title={title}>{title}</span>}
        {!mockup.tooLong && !mockup.empty && (
          <button
            type="button"
            className={BUTTON_CLASS_NAME}
            aria-label={codeLabel}
            title={codeLabel}
            aria-pressed={showCode}
            onClick={() => {
              setFolded(false)
              setShowCode(!showCode)
            }}
          >
            <Icon name="code" size={16} />
          </button>
        )}
        <CopyBlockButton
          text={mockup.html}
          variant="ghost"
          boxClassName="h-7 w-7 shrink-0"
          iconClassName="text-[15px]"
          idleLabel={t('mockupBlock.copyCode')}
          copiedLabel={t('chartBlock.copied')}
          failedLabel={t('chartBlock.copyFailed')}
        />
        <button
          type="button"
          className={BUTTON_CLASS_NAME}
          disabled={mockup.empty || mockup.tooLong}
          aria-label={openLabel}
          title={openLabel}
          onClick={() => void withProjectFiles(mockup.html, projectFolder, threadId)
            .then((whole) => openMockupInAddomBrowser(threadId, buildMockupDocument(whole, { theme: readMockupTheme() })))}
        >
          <Icon name="lucide:globe" size={15} />
          {mockup.page ? openLabel : null}
        </button>
      </figcaption>
      {body && <div hidden={folded}>{body}</div>}
    </figure>
  )
})

function MockupBlock({ text }) {
  const { t } = useTranslation('core')
  // Half a mockup draws the wrong thing at the wrong size, so it runs only once its fence is closed.
  if (useStillWritten(text)) return <DrawingLine label={t('mockupBlock.drawing')} />
  return <MockupCard source={String(text ?? '')} />
}

export default React.memo(MockupBlock, (prev, next) => prev.text === next.text)
