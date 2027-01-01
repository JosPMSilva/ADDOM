// A running step says so by its text: the same soft sweep the turn's status has. The sweep paints the
// letters itself, so the words inside it carry no colour of their own.
export const RUNNING_ROW_TEXT = 'addom-shimmer-text-quiet'

/**
 * A step row's label: dimmer verb, mid-tone identity. Reasoning stays on text-secondary (brighter
 * gray, not primary/white). Ligatures stay off: a label quotes commands and paths, and a contextual
 * arrow would change what "=>" reads as.
 */
export default function ExecutionToolRowLabel({
  label = '',
  verb = '',
  identity = '',
  suffix = '',
  className = '',
  identityMono = false,
  running = false,
  // The part of a group's sentence that tells its latest step: in a live turn only that part moves.
  newest = '',
} = {}) {
  const full = String(label || '').trim()
  const verbText = String(verb || '').trim()
  const identityText = String(identity || '').trim()
  const suffixText = String(suffix || '').trim()
  const text = full || verbText
  const newestText = String(newest || '').trim()
  const newestAt = newestText ? text.indexOf(newestText) : -1
  if (verbText && identityText) {
    // The cut mark takes the row's own colour, so the row has that of the text it cuts.
    return (
      <span className={`chat-typo-exec-row-label min-w-0 truncate [font-variant-ligatures:none] ${running ? RUNNING_ROW_TEXT : 'text-text-subtle'} ${className}`.trim()}>
        <span className={running ? undefined : 'chat-typo-exec-row-verb text-text-tertiary'}>{verbText}</span>
        {' '}
        <span className={`${running ? '' : 'chat-typo-exec-row-identity text-text-subtle'}${identityMono ? ' chat-typo-exec-row-identity-mono font-mono [font-variant-ligatures:none]' : ''}`}>{identityText}</span>
        {suffixText ? <ExecutionRowMeta data-ui="execution-tool-range">{suffixText}</ExecutionRowMeta> : null}
      </span>
    )
  }
  return (
    <span className={`chat-typo-exec-row-label min-w-0 truncate [font-variant-ligatures:none] ${running ? RUNNING_ROW_TEXT : 'chat-typo-exec-row-verb text-text-tertiary'} ${className}`.trim()}>
      {newestAt < 0 ? text : <>{text.slice(0, newestAt)}<span data-newest-step>{text.slice(newestAt, newestAt + newestText.length)}</span>{text.slice(newestAt + newestText.length)}</>}
    </span>
  )
}

// A row's qualifier (line range, running seconds) after a middle dot, quieter than the row text.
export function ExecutionRowMeta({ children, className = '', ...props }) {
  return (
    <span className={`chat-typo-exec-row-meta shrink-0 ${className}`.trim()} {...props}>
      <span className="chat-typo-exec-row-meta-sep" aria-hidden="true">·</span>
      {children}
    </span>
  )
}
