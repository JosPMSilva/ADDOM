// Shared look for Settings controls: one 28px height, 13px control text, one segment style.
// Rows put the label on the left and these controls flush right (FieldRow).

export const SETTINGS_BUTTON = 'inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-surface-border bg-transparent px-2.5 text-[13px] font-medium text-text-secondary transition-colors enabled:hover:border-border-hover enabled:hover:bg-surface-panel enabled:hover:text-text-primary disabled:opacity-50'

export const SETTINGS_INPUT = 'h-7 rounded-md border border-surface-border bg-surface px-2 text-[13px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent/60 focus:ring-1 focus:ring-accent/20'

// A ghost dropdown: value and chevron, no box until hovered (styles in settings-select.css).
export const SETTINGS_SELECT = 'settings-select'

export const SETTINGS_SEGMENT_GROUP = 'inline-flex shrink-0 items-center gap-0.5 rounded-md bg-surface p-0.5 ring-1 ring-inset ring-surface-border/70'

export function settingsSegmentItem(selected) {
  return [
    'inline-flex h-6 items-center justify-center gap-1.5 rounded-[5px] px-2.5 text-[13px] transition-colors',
    selected
      ? 'bg-surface-panel-alt font-medium text-text-primary'
      : 'text-text-secondary hover:text-text-primary',
  ].join(' ')
}

