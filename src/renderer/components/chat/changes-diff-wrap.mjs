import { create } from 'zustand'

function readFlag(storageKey, fallback) {
  try {
    const stored = window.localStorage.getItem(storageKey)
    return stored === null ? fallback : stored !== '0'
  } catch {
    return fallback
  }
}

/** An on/off view choice for one diff surface, remembered on this device. */
export function createDiffViewPreference(storageKey, fallback = true) {
  return create((set) => ({
    value: typeof window === 'undefined' ? fallback : readFlag(storageKey, fallback),
    setValue: (value) => {
      const next = Boolean(value)
      try {
        window.localStorage.setItem(storageKey, next ? '1' : '0')
      } catch {
        // Storage can be unavailable; the choice still holds for this session.
      }
      set({ value: next })
    },
  }))
}

/** Whether the Changes panel wraps long lines (on by default). */
export const useChangesWrapStore = createDiffViewPreference('addom.changes.wrapLines')

/** File history's diff: wrap long lines, side by side (off = inline), unchanged lines folded. */
export const useFileHistoryWrapStore = createDiffViewPreference('addom.fileHistory.wrapLines')
export const useFileHistorySideBySideStore = createDiffViewPreference('addom.fileHistory.sideBySide')
export const useFileHistoryChangesOnlyStore = createDiffViewPreference('addom.fileHistory.changesOnly', false)

/**
 * "Open all files" lives in the panel header beside line wrapping, but the open files belong to the
 * Changes view. The view reports here whether it has files to open and whether all are open, and
 * reads the header's requests as a count it answers once per change.
 */
export const useChangesOpenAllStore = create((set) => ({
  available: false,
  allOpen: false,
  requests: 0,
  report: (available, allOpen) => set((state) => (
    state.available === available && state.allOpen === allOpen ? state : { available, allOpen }
  )),
  request: () => set((state) => ({ requests: state.requests + 1 })),
}))
