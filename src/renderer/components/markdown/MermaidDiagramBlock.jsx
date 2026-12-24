import React from 'react'
import { useTranslation } from 'react-i18next'
import { AnswerBlockContext } from '../chat/final-document/answer-block-context.mjs'
import ExpandedAnswer from '../chat/final-document/ExpandedAnswer.jsx'
import Icon from '../ui/Icon.jsx'
import CodeSnippetBlock from '../chat/CodeSnippetBlock.jsx'
import CopyBlockButton from '../chat/CopyBlockButton.jsx'
import { loadMermaidRenderer } from './mermaid-diagram-loader.mjs'
import {
  getResolvedAppearanceMode,
  getResolvedThemePalette,
  subscribeAppearanceChanges,
} from '../../theme/appearance-runtime.mjs'

// A reply still streaming changes the diagram on every token; draw once the text settles.
const SETTLE_DELAY_MS = 300

const TOGGLE_CLASS_NAME = 'chat-typo-code-label rounded px-1.5 py-0.5 text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary'

function currentDiagramTheme() {
  const fontFamily = typeof document !== 'undefined' && document.body
    ? window.getComputedStyle(document.body).fontFamily
    : ''
  return {
    colors: getResolvedThemePalette()?.colors || {},
    appearance: getResolvedAppearanceMode(),
    fontFamily,
  }
}

// The diagram is a picture: a link Mermaid kept must not navigate the app window.
function keepLinksInert(event) {
  if (event.target instanceof Element && event.target.closest('a')) event.preventDefault()
}

function MermaidDiagramBlock({ text }) {
  const { t } = useTranslation('core')
  const source = String(text ?? '')
  const answer = React.useContext(AnswerBlockContext)
  const [expanded, setExpanded] = React.useState(null)
  const diagramRef = React.useRef(null)
  const [drawn, setDrawn] = React.useState(null)
  const [showCode, setShowCode] = React.useState(false)
  const [themeVersion, bumpThemeVersion] = React.useReducer((value) => value + 1, 0)
  const firstDrawRef = React.useRef(true)
  const toggleRef = React.useRef(null)
  const refocusToggleRef = React.useRef(false)

  React.useEffect(() => subscribeAppearanceChanges(() => bumpThemeVersion()), [])

  React.useEffect(() => {
    if (import.meta.env.SSR || !source.trim()) return undefined
    let cancelled = false
    const delay = firstDrawRef.current ? 0 : SETTLE_DELAY_MS
    firstDrawRef.current = false
    const timer = setTimeout(async () => {
      const render = await loadMermaidRenderer()
      if (cancelled) return
      const svg = render ? await render(source, currentDiagramTheme()) : null
      if (!cancelled) setDrawn({ source, svg })
    }, delay)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [source, themeVersion])

  // The toggle moves between the diagram and code headers; keep keyboard focus on it.
  React.useEffect(() => {
    if (!refocusToggleRef.current) return
    refocusToggleRef.current = false
    toggleRef.current?.focus()
  }, [showCode])

  const svg = drawn?.source === source ? drawn.svg : null
  const activeExpanded = expanded?.source === source ? expanded : null
  if (!svg) return <CodeSnippetBlock text={source} language="mermaid" />

  const toggle = (
    <button
      ref={toggleRef}
      type="button"
      className={TOGGLE_CLASS_NAME}
      onClick={() => {
        refocusToggleRef.current = true
        setShowCode((value) => !value)
      }}
    >
      {showCode ? t('markdownDiagram.showDiagram') : t('markdownDiagram.showCode')}
    </button>
  )
  if (showCode) return <CodeSnippetBlock text={source} language="mermaid" headerAction={toggle} />

  const diagram = (
    <div
      className="overflow-x-auto rounded-md border border-surface-border/50 bg-surface-raised px-3 py-3 [&_svg]:mx-auto [&_svg]:block"
      style={activeExpanded ? { minWidth: activeExpanded.width } : undefined}
      onClickCapture={keepLinksInert}
      // Mermaid's strict mode encodes labels and sanitizes the SVG with DOMPurify.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )

  return (
    <figure className="group/code-snippet m-0 flex w-full flex-col gap-1" data-chat-render="mermaid-diagram">
      <div className="flex w-full items-center gap-2 pt-0.5">
        <figcaption className="chat-typo-code-label">{t('markdownDiagram.title')}</figcaption>
        <div className="ml-auto flex items-center">
          {toggle}
          {answer && (
            <button type="button" className="answer-action" aria-haspopup="dialog"
              aria-label={t('answerContent.diagram')} title={t('answerContent.diagram')}
              onClick={() => {
                const node = diagramRef.current
                const width = node.querySelector('svg')?.viewBox.baseVal.width || 0
                setExpanded({ source, height: node.offsetHeight, width: Math.min(width + 28, 4096) })
              }}>
              <Icon name="arrows-out" size={14} />
            </button>
          )}
        </div>
        <CopyBlockButton
          text={source}
          variant="ghost"
          className="md:opacity-0 md:group-hover/code-snippet:opacity-100 md:group-focus-within/code-snippet:opacity-100 md:transition-opacity"
        />
      </div>
      <div ref={diagramRef} style={activeExpanded ? { height: activeExpanded.height } : undefined}>
        {activeExpanded ? (
          <ExpandedAnswer title={t('markdownDiagram.title')} onClose={() => setExpanded(null)}>
            {diagram}
          </ExpandedAnswer>
        ) : diagram}
      </div>
    </figure>
  )
}

export default React.memo(MermaidDiagramBlock, (prev, next) => prev.text === next.text)
