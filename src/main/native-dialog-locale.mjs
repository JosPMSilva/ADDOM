import { app } from 'electron'
import { getSettings } from './settings.mjs'
import { ENGLISH_NATIVE_DIALOG_STRINGS, resolveNativeDialogStrings } from './native-dialog-strings.mjs'

// Native dialogs follow the interface language the user picked, or the OS language for "System default".
export function getNativeDialogStrings() {
  try {
    const languages = typeof app?.getPreferredSystemLanguages === 'function' ? app.getPreferredSystemLanguages() : []
    const language = typeof app?.getLocale === 'function' ? app.getLocale() : ''
    return resolveNativeDialogStrings(getSettings()?.uiLocale, { language, languages })
  } catch {
    return ENGLISH_NATIVE_DIALOG_STRINGS
  }
}
