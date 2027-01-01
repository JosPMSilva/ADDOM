// One look for the menus that open above the composer: "/" commands and "@" references.

export const COMPOSER_MENU_WRAPPER = 'absolute left-0 bottom-[calc(100%+8px)] z-40 w-full'
export const COMPOSER_MENU_PANEL = 'rounded-lg border border-surface-border bg-surface-panel p-1 shadow-[0_18px_40px_rgb(var(--theme-shadow-rgb)_/_0.24)]'
export const COMPOSER_MENU_LIST = 'max-h-56 overflow-y-auto scrollbar-thin'
export const COMPOSER_MENU_GROUP_LABEL = 'px-2 pb-0.5 pt-1.5 text-[10px] text-text-tertiary'
export const COMPOSER_MENU_ROW = 'flex min-h-6 items-center gap-2'
export const COMPOSER_MENU_LABEL = 'min-w-0 flex-1 truncate text-xs font-medium'
export const COMPOSER_MENU_META = 'shrink-0 truncate text-[10px] text-text-tertiary'

/** `hover: false` for a list where a moving mouse selects the row, so only one row ever looks chosen. */
export function composerMenuOptionClass(selected, { hover = true } = {}) {
  return [
    'group w-full rounded-md px-2 py-1.5 text-left transition-colors',
    selected
      ? 'bg-surface-border/60 text-text-primary'
      : `text-text-secondary ${hover ? 'hover:bg-surface-border/60 hover:text-text-primary' : ''}`,
  ].join(' ')
}
