// Every provider row puts its logo and name in one fixed column, so the status, key fields and
// account controls start at the same place down the page; it is as tall as the controls beside it.
export const PROVIDER_NAME_COLUMN = 'flex min-w-0 shrink-0 items-center gap-2.5 sm:w-[160px]'

// Row actions share one size and spacing, so the icons at the end of each row line up.
export const PROVIDER_ROW_ICON_BUTTON = 'flex size-7 shrink-0 items-center justify-center rounded-md transition-colors'

// The action slot at the end of a row. Every row's slot is the same width on wide screens and its
// content ends at the right edge, so a local app's model count lines up with the arrow of the
// download link in the row above it. Both carry the same horizontal padding, so their edges match.
export const PROVIDER_ROW_ACTION_SLOT = 'flex h-7 items-center justify-end sm:min-w-[144px]'

// Links that leave ADDOM (get a key, download an app) are named text with an outward arrow.
export const PROVIDER_ROW_TEXT_LINK ='inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[13px] text-text-secondary transition-colors hover:bg-surface-panel hover:text-text-primary'

// One line of the OpenAI account: one control tall, with no rule between lines.
export const ACCOUNT_LINE = 'flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1'
// ChatGPT plan: the access toggle and the account lines share one line. Every part is one control
// tall, so the toggle, the account text and its actions sit on one axis; narrow rows wrap the lines under the toggle.
export const ACCOUNT_ROW_WITH_ACCESS = 'flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1'
export const ACCOUNT_ROW_LINES = 'flex min-w-[260px] flex-1 flex-col gap-1'
export const ACCOUNT_LINE_TEXT = 'min-w-0 flex-1 basis-36 text-[13px] leading-5 text-text-primary'
export const ACCOUNT_LINE_NOTE = 'text-[12px] leading-4 text-text-muted'
// The account line ends with its actions at the right, also when a narrow card wraps them under the address.
export const ACCOUNT_LINE_ACTIONS = 'ml-auto flex shrink-0 items-center justify-end gap-1'
export const ACCOUNT_ACTION = 'inline-flex h-7 shrink-0 items-center rounded-md px-2.5 text-[13px] transition-colors disabled:opacity-45'
export const ACCOUNT_ACTION_QUIET = `${ACCOUNT_ACTION} text-text-secondary hover:bg-surface-panel hover:text-text-primary`
export const ACCOUNT_ACTION_PRIMARY = `${ACCOUNT_ACTION} bg-primary-fill font-medium text-on-primary hover:bg-primary-fill-hover`

// Logos sit a little inside the 16px slot: the artwork has no padding of its own.
export const PROVIDER_LOGO_SIZE = 'h-[13px] w-[13px]'
