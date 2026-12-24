import { formatNativeDialogString } from './native-dialog-strings.mjs'

export const ADDOM_RELEASES_URL = 'https://github.com/JosPMSilva/ADDOM/releases/latest'

// A profile written by a newer ADDOM stops startup before any window or
// database connection opens. The user can open the releases page or quit;
// nothing in the profile is touched either way. Returns true when startup
// must stop.
export async function refuseNewerProfileAtStartup({ inspect, dialog, shell, quit, strings }) {
  const newer = inspect()
  if (!newer) return false
  const version = newer.writtenByVersion || `schema ${newer.userVersion}`
  const { response } = await dialog.showMessageBox({
    type: 'error',
    title: 'ADDOM',
    message: strings.profileNewerMessage,
    detail: formatNativeDialogString(strings.profileNewerDetail, { version }),
    buttons: [strings.updateApp, strings.quit],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  })
  if (response === 0) {
    try { await shell.openExternal(ADDOM_RELEASES_URL) } catch { /* Quit either way. */ }
  }
  quit()
  return true
}
