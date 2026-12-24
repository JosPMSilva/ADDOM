import { create } from 'zustand'

// Editor view choices that apply to every tab and survive a restart.
const WORD_WRAP_KEY = 'addom.editor.wordWrap'

function readWordWrap() {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(WORD_WRAP_KEY) === '1'
  } catch {
    return false
  }
}

const useEditorViewPreferences = create((set, get) => ({
  wordWrap: readWordWrap(),
  toggleWordWrap() {
    const wordWrap = !get().wordWrap
    try {
      if (typeof window !== 'undefined') window.localStorage?.setItem(WORD_WRAP_KEY, wordWrap ? '1' : '0')
    } catch {
      // The choice still applies for this session.
    }
    set({ wordWrap })
  },
}))

export default useEditorViewPreferences
