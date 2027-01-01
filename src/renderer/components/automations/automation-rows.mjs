// The plain rows both views and an automation's runs share: a thin line between them, a soft fill under the pointer.
export const ROWS = '-mx-3'
export const ROW_ITEM = 'relative not-first:before:absolute not-first:before:inset-x-3 not-first:before:top-0 not-first:before:h-px not-first:before:bg-text-primary/10'
export const ROW = 'flex w-full items-center gap-x-4 gap-y-1 rounded-[10px] px-3 py-3 text-left outline-none @max-[32rem]/automations:flex-wrap'
export const ROW_BUTTON = `${ROW} transition-colors hover:bg-text-primary/5 focus-visible:ring-2 focus-visible:ring-accent/60`
export const ROW_MAIN = 'min-w-0 flex-1'
// At the end of the row, or on a line of its own in a narrow window.
export const ROW_ASIDE = 'block max-w-[45%] text-right text-[13px] text-text-secondary first-letter:uppercase @max-[32rem]/automations:max-w-none @max-[32rem]/automations:basis-full @max-[32rem]/automations:text-left'
