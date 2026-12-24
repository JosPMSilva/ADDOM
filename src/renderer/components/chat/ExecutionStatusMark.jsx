import Icon from '../ui/Icon.jsx'

const MARK_ICONS = { '✓': 'check', '×': 'x', '–': 'minus' }
// Icons inside the row's mark and caret boxes render as blocks, so a font glyph and a line SVG
// centre on the same midline instead of sitting on the text baseline.
const BLOCK = { display: 'block' }

// A step's status beside its row text. Text glyphs sit on the baseline and look low next to the
// label, so each mark is drawn in a fixed box centred on the line: a dot that pulses while the
// step runs (opacity only, so it never moves), and an icon once it ends. `icon` names a mark of
// its own (the compaction row's).
export default function ExecutionStatusMark({ mark = '', icon = '', className = '', ...props }) {
  const iconName = icon || MARK_ICONS[mark]
  return (
    <span
      data-ui="execution-status-mark"
      data-status-mark={mark || icon || undefined}
      className={`inline-flex h-3.5 w-4 shrink-0 items-center justify-center text-text-subtle ${className}`.trim()}
      {...props}
    >
      {/* An SVG like the caret beside it: a CSS box snaps to whole device pixels on fractional row
          positions (scaled displays) and sat half a pixel off the caret's midline. */}
      {mark === '…' ? (
        <svg data-ui="execution-status-running" className="activity-blink" width="6" height="6" viewBox="0 0 6 6" style={BLOCK} aria-hidden="true">
          <circle cx="3" cy="3" r="3" fill="currentColor" />
        </svg>
      ) : null}
      {iconName ? <Icon name={iconName} size={icon ? 12 : 11} style={icon ? { ...BLOCK, height: 12 } : BLOCK} /> : null}
      {mark && mark !== '…' && !iconName ? mark : null}
    </span>
  )
}

// A row's disclosure caret, in a box of the mark's height so both share one midline.
export function ExecutionRowCaret({ open = false, className = '', ...props }) {
  return (
    <span data-ui="execution-row-caret" className={`flex h-3.5 shrink-0 items-center ${className}`.trim()} aria-hidden="true" {...props}>
      <Icon name={open ? 'caret-down' : 'caret-right'} size={11} style={BLOCK} />
    </span>
  )
}
