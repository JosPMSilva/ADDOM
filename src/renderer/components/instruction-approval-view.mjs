import { computeLineDiff } from './diff/line-diff.mjs'

// What the approval card for an instruction-file change shows, apart from the title.

// The git fact for the private ADDOM.md as it is now: a new file is about to be kept out; an existing one
// says what git does with it. Null for AGENTS.md and the global file, which promise nothing about git,
// and for a folder without git. Returns [translation key, English text].
const GIT_NOTES = Object.freeze({
  ignored: ['keptOutOfGit', 'Kept out of git.'],
  newPrivate: ['willKeepOutOfGit', 'ADDOM will keep it out of git.'],
  tracked: ['trackedByGit', 'Git tracks this file, so the change can be committed.'],
  untracked: ['notIgnoredByGit', 'Git does not ignore this file.'],
})
export function instructionGitNote(toolInput = {}) {
  if (toolInput?.target !== 'project') return null
  const state = String(toolInput.git_state || '')
  const kind = toolInput.file_exists === false && state === 'untracked' ? 'newPrivate' : state
  return Object.hasOwn(GIT_NOTES, kind) ? GIT_NOTES[kind] : null
}

// The changed lines as plain lines (blank ones left out), and whether the diff was cut: a large change
// is shortened to keep the window responsive, and its omitted lines carry no hidden text.
export function instructionChangeLines(prevContent = '', newContent = '') {
  const diff = computeLineDiff(prevContent ?? '', newContent ?? '')
  return {
    lines: diff.filter((segment) => segment.type === 'added' || segment.type === 'removed')
      .flatMap((segment) => segment.lines.map((line) => ({ type: segment.type, text: String(line.text ?? '') })))
      .filter((line) => line.text.trim()),
    partial: diff.some((segment) => segment.type === 'ellipsis' && !Array.isArray(segment.hiddenLines)),
  }
}
