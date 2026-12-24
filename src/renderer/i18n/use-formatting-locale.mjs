import React from 'react'
import { resolveActiveRendererUiLocale } from './init.mjs'
import useSettingsStore from '../store/useSettingsStore.js'

// The locale the formatters use, from the user's interface language. A hook of its own, so the
// plain formatters stay free of React and the settings store, which stores import them.
export function useRendererFormattingLocale() {
  const uiLocale = useSettingsStore((state) => state.uiLocale)
  return React.useMemo(
    () => resolveActiveRendererUiLocale(uiLocale),
    [uiLocale],
  )
}
