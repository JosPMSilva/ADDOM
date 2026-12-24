import { useEffect, useRef, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { formatEvidenceDuration } from './evidence-duration.mjs'

// Within this many pixels of the end the box still counts as following the output.
const FOLLOW_SLACK_PX = 8
// A result that only restates the exit code; the footer already shows it.
const EXIT_ONLY_RESULT = /^exit(?: code)?:? -?\d+$/i

function scrollToEnd(node) {
  if (node) node.scrollTop = node.scrollHeight
}

/**
 * An expanded command as one card: the command, its output as a terminal shows it (no
 * wrapping, scrolls both ways), then duration and exit code. The output opens on its newest
 * lines and follows live output until the user scrolls up; "Jump to latest" goes back.
 */
export default function CommandEvidenceCard({ sections = [] }) {
  const { t } = useRendererTranslation(['core'])
  const outputRef = useRef(null)
  const followingRef = useRef(true)
  const [following, setFollowing] = useState(true)
  const byKey = new Map(sections.map((section) => [String(section.key || ''), section]))
  const command = byKey.get('command')?.value || ''
  const outputs = sections.filter((section) => String(section.key || '').startsWith('output:'))
  const retention = byKey.get('output-retention')
  const missing = byKey.get('result-missing')
  const backgroundStart = byKey.get('background-start')
  const exitCodeValue = byKey.get('exit-code')?.value
  const exitCode = exitCodeValue === undefined ? null : Number(exitCodeValue)
  const rawResult = byKey.get('result')?.value || ''
  const result = exitCode !== null && EXIT_ONLY_RESULT.test(rawResult) ? '' : rawResult
  const durationMs = Number(byKey.get('duration')?.durationMs || 0)
  const outputText = `${outputs.map((section) => section.value).join('\n')}\n${result}`

  // Live output arrives many times a second: follow it once per frame, after paint, not before
  // every paint (a layout read and write per chunk).
  const scrollFrameRef = useRef(0)
  useEffect(() => {
    if (!followingRef.current || scrollFrameRef.current) return
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = 0
      if (followingRef.current) scrollToEnd(outputRef.current)
    })
  }, [outputText])
  useEffect(() => () => { if (scrollFrameRef.current) cancelAnimationFrame(scrollFrameRef.current) }, [])

  const handleScroll = (event) => {
    const node = event.currentTarget
    const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight <= FOLLOW_SLACK_PX
    followingRef.current = atEnd
    setFollowing(atEnd)
  }
  const jumpToLatest = () => {
    followingRef.current = true
    setFollowing(true)
    scrollToEnd(outputRef.current)
  }
  const translate = (section) => t(section.valueKey, { defaultValue: section.value })
  const hasOutput = outputs.length > 0 || Boolean(result)
  const hasFooter = durationMs > 0 || exitCode !== null || (hasOutput && !following)

  return (
    <div
      // Borderless like the other result blocks, inset the same on both sides so it sits inside the
      // row's caret and status columns.
      className="mb-2 ml-5 mr-5 mt-1 overflow-hidden rounded-lg bg-surface-panel/60"
      data-ui="command-evidence-card"
    >
      {command ? (
        // Clamped text is clipped at the padding box, so the clamp sits inside the padding;
        // otherwise a third line shows through the bottom padding.
        <div className="px-3 py-2" data-ui="command-evidence-command" title={command}>
          <div className="chat-typo-exec-output-body line-clamp-2 break-words font-mono text-text-primary">
            <span className="select-none text-text-tertiary" aria-hidden="true">$ </span>
            {command}
          </div>
        </div>
      ) : null}
      {retention ? (
        <div className="chat-typo-exec-output-body border-t border-divider px-3 pt-1.5 text-text-tertiary" data-ui="command-evidence-retention">
          {translate(retention)}
        </div>
      ) : null}
      {hasOutput ? (
        <pre
          ref={outputRef}
          onScroll={handleScroll}
          tabIndex={0}
          data-ui="command-evidence-output"
          className={`exec-output-scroll chat-typo-exec-output-body max-h-56 overflow-auto whitespace-pre px-3 py-2 font-mono text-text-secondary outline-none focus-inset${retention ? '' : ' border-t border-divider'}`}
        >
          {outputs.map((section, index) => (
            <span key={String(section.key)} data-stream={section.stream || undefined} className={section.stream === 'stderr' ? 'text-danger-soft' : undefined}>
              {index > 0 ? '\n' : ''}{index === 0 && retention ? String(section.value).replace(/^…\n/, '') : section.value}
            </span>
          ))}
          {result ? <span data-ui="command-evidence-result">{outputs.length > 0 ? '\n' : ''}{result}</span> : null}
        </pre>
      ) : null}
      {backgroundStart ? (
        <div className="chat-typo-exec-output-body border-t border-divider px-3 py-1.5 text-text-secondary" data-ui="command-evidence-background-start">
          {t(backgroundStart.valueKey, { ...backgroundStart.valueValues, defaultValue: backgroundStart.value })}
        </div>
      ) : null}
      {missing ? (
        <div className="chat-typo-exec-output-body border-t border-divider px-3 py-1.5 text-text-tertiary">{translate(missing)}</div>
      ) : null}
      {hasFooter ? (
        <div className="chat-typo-exec-row-label flex min-h-7 items-center justify-between gap-3 border-t border-divider px-3 py-1 text-text-tertiary" data-ui="command-evidence-footer">
          <span className="tabular-nums">{durationMs > 0 ? formatEvidenceDuration(durationMs) : ''}</span>
          <span className="flex items-center gap-3">
            {hasOutput && !following ? (
              <button
                type="button"
                data-ui="command-evidence-jump"
                className="rounded-sm text-text-secondary outline-none hover:text-text-primary"
                onClick={jumpToLatest}
              >
                {t('core:executionStream.evidence.jumpToLatest', { defaultValue: 'Jump to latest' })}
              </button>
            ) : null}
            {exitCode !== null ? (
              <span className={`tabular-nums${exitCode !== 0 ? ' text-danger-soft' : ''}`} data-ui="command-evidence-exit-code">
                {t('core:executionStream.evidence.exitCode', { defaultValue: 'Exit code' })} {exitCode}
              </span>
            ) : null}
          </span>
        </div>
      ) : null}
    </div>
  )
}
