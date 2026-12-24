// What the Memory panel's Instructions tab shows for each instruction file, apart from the layout.
// Pure: the tab component keeps the state and calls these.

// The git fact a row's pill states: [translation key, English text, tone]. It follows git's real
// state, so a tracked private file or an AGENTS.md git does not track yet is never mislabelled.
const PILLS = Object.freeze({
  project: {
    ignored: ['keptOutOfGit', 'kept out of git', ''],
    tracked: ['trackedByGit', 'tracked by git', 'warn'],
    untracked: ['notKeptOut', 'not ignored by git', 'warn'],
  },
  agents: {
    tracked: ['sharedInGit', 'shared in git', ''],
    untracked: ['notInGitYet', 'not in git yet', ''],
    ignored: ['ignoredByGit', 'ignored by git', ''],
  },
})
export function instructionFilePill(file = {}) {
  if (!file?.exists || file.error) return null
  return PILLS[file.key]?.[String(file.git?.state || '')] || null
}

// A file the panel cannot show: the reason as a plain note, never the empty state (which would offer
// to overwrite a file that is still there).
const READ_ERRORS = Object.freeze({
  instruction_file_outside_folder: ['outsideFolder', 'This file is a link to a file outside its folder, so ADDOM does not read it. Replace the link with the file itself to use it.'],
  instruction_file_too_large: ['tooLarge', 'This file is over 4 MiB, so ADDOM does not read it. Shorten it outside ADDOM.'],
  instruction_file_not_file: ['notFile', 'Something other than a file has this name, so ADDOM does not read it.'],
})
export function instructionFileReadError(file = {}) {
  if (!file?.error) return null
  return READ_ERRORS[file.error] || ['unreadable', 'ADDOM could not read this file.']
}

// One file's editor: the text on disk it was opened on, and the user's unsaved text (null when clean).
export function openedFile(file = {}) {
  return { exists: Boolean(file.exists), revision: String(file.revision || ''), text: String(file.text || ''), draft: null }
}
export const isDirty = (opened) => Boolean(opened) && opened.draft !== null && opened.draft !== opened.text

// A save confirms the submitted text. Anything typed since then belongs to the next save.
export function afterInstructionSave(opened, text, revision) {
  const draft = opened.draft === text ? null : opened.draft
  return { opened: { exists: true, revision, text, draft }, state: draft === null ? 'clean' : 'dirty' }
}

// The file on disk changed under the editor. A clean editor follows the disk. A dirty one (or a file
// being created) keeps the user's text and says what happened: changed elsewhere (conflict) or deleted.
const keepsDraft = (opened) => Boolean(opened) && opened.draft !== null && (isDirty(opened) || !opened.exists)
export function followDisk(opened, file = {}) {
  if (!keepsDraft(opened)) return { opened: openedFile(file), state: 'clean' }
  if (String(file.revision || '') === opened.revision) return { opened, state: 'dirty' }
  if (!file.exists && opened.exists) return { opened, state: 'deleted', disk: file }
  return { opened, state: 'conflict', disk: file }
}

// Which view the right side shows for the selected file.
export function instructionFileView(file = {}, opened = null, diskState = 'clean') {
  if (!file || file.available === false) return 'unavailable'
  if (file.error) return 'error'
  if (diskState === 'deleted') return 'deleted'
  if (diskState === 'conflict') return 'conflict'
  if (!file.exists && opened?.draft === null) return 'missing'
  return 'editor'
}

// The load line under the list: what the next reply carries and its share of the room before compaction.
export function instructionLoad(load = {}) {
  const files = Number(load.files) || 0
  const tokens = Number(load.tokens) || 0
  const room = Number(load.roomTokens) || 0
  const share = room > 0 ? tokens / room : null
  const warnShare = Number(load.warnShare) || 0
  return { files, tokens, room, share, warnShare, over: share !== null && warnShare > 0 && share > warnShare }
}

// "Last change" under the title: the model (with its thread, which the line opens), the user, or an
// edit ADDOM did not make. Null when ADDOM never wrote the file.
export function instructionLastChange(lastChange = null) {
  if (!lastChange) return null
  if (lastChange.actor === 'outside') return { kind: 'outside' }
  if (lastChange.actor === 'model') {
    return { kind: 'model', at: Number(lastChange.at) || 0, threadTitle: String(lastChange.threadTitle || ''),
      target: lastChange.threadId && lastChange.projectId ? { projectId: lastChange.projectId, threadId: lastChange.threadId } : null }
  }
  if (lastChange.actor === 'user') return { kind: 'user', at: Number(lastChange.at) || 0 }
  return null
}

// Save failures as the user reads them. A conflict is not here: it becomes the conflict view.
const SAVE_ERRORS = Object.freeze({
  instruction_file_not_kept_out: 'saveNotKeptOut',
  instruction_file_too_large: 'saveTooLarge',
  instruction_file_outside_folder: 'saveOutsideFolder',
  instruction_file_linked: 'saveLinked',
  no_project: 'saveNoProject',
})
export function instructionSaveError(result = {}) {
  const key = SAVE_ERRORS[result?.error]
  // The not-kept-out message names the git rule, so it is shown as main wrote it.
  if (result?.error === 'instruction_file_not_kept_out' && result.message) return { key, message: result.message }
  return { key: key || 'saveFailed', message: '' }
}
