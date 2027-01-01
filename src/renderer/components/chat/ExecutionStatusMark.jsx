import Icon from '../ui/Icon.jsx'

// The caret renders as a block in a fixed box, so it sits at the middle of the text, not on its baseline.
const BLOCK = { display: 'block' }

// A row's disclosure caret, right after its text, so a row that opens says so without the pointer.
export function ExecutionRowCaret({ open = false, className = '', ...props }) {
  return (
    <span data-ui="execution-row-caret" className={`flex h-3.5 shrink-0 items-center text-text-tertiary ${className}`.trim()} aria-hidden="true" {...props}>
      <Icon name={open ? 'caret-down' : 'caret-right'} size={11} style={BLOCK} />
    </span>
  )
}
