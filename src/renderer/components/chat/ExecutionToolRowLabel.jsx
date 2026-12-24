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
} = {}) {
  const full = String(label || '').trim()
  const verbText = String(verb || '').trim()
  const identityText = String(identity || '').trim()
  const suffixText = String(suffix || '').trim()
  if (verbText && identityText) {
    return (
      <span className={`chat-typo-exec-row-label min-w-0 truncate [font-variant-ligatures:none] ${className}`.trim()}>
        <span className="chat-typo-exec-row-verb text-text-tertiary">{verbText}</span>
        {' '}
        <span className={`chat-typo-exec-row-identity text-text-subtle${identityMono ? ' chat-typo-exec-row-identity-mono font-mono [font-variant-ligatures:none]' : ''}`}>{identityText}</span>
        {suffixText ? <ExecutionRowMeta data-ui="execution-tool-range">{suffixText}</ExecutionRowMeta> : null}
      </span>
    )
  }
  return (
    <span className={`chat-typo-exec-row-label chat-typo-exec-row-verb min-w-0 truncate text-text-tertiary [font-variant-ligatures:none] ${className}`.trim()}>
      {full || verbText}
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
