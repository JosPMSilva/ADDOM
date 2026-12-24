import path from 'node:path'

import { getUserDataPath } from '../platform/electron-app.mjs'
import { noteProjectContextSeen, projectContextHash, projectContextSeen } from '../chat/project-context.mjs'
import { recordInstructionFileChange } from '../chat/instruction-file-changes.mjs'
import { ABSENT_REVISION, InstructionFileConflictError, assertInstructionFileWritable, instructionFileNotKeptOut, readInstructionFile, writeInstructionFile } from '../chat/instruction-files.mjs'

// update_instructions: the model changes one of the user's instruction files, named by target, never by
// path. Outside Full access the user approves each change on a card with the diff; in every mode the
// change shows as a row in the turn.

export const INSTRUCTION_TARGET_LABELS = Object.freeze({
  global: 'ADDOM.md (all projects)',
  agents: 'AGENTS.md (this project, shared)',
  project: 'ADDOM.md (this project, private)',
})

const fail = (message, code) => Object.assign(new Error(message), { code })

// An empty string counts as not given, as null does: a model fills unused fields either way. Emptying a
// file is left to the user.
const given = value => typeof value === 'string' && value !== ''

function nextText(current, input) {
  const modes = ['content', 'append', 'old_text'].filter(key => given(input[key]))
  if (modes.length !== 1) throw fail('Give exactly one of content (the whole file), append, or old_text with new_text.', 'invalid_input')
  if (given(input.content)) return input.content
  if (given(input.append)) {
    if (!input.append.trim()) throw fail('append is empty.', 'invalid_input')
    // Blank lines the model puts before its block separate it from the text above: none on an empty
    // file, at most one otherwise.
    const lead = input.append.match(/^(?:[ \t]*\r?\n)*/)[0]
    const block = input.append.slice(lead.length)
    const above = current.trim() ? `${current}${current.endsWith('\n') ? '' : '\n'}` : ''
    const gap = above && lead && !/\n[ \t]*\r?\n$/.test(`\n${above}`) ? '\n' : ''
    return `${above}${gap}${block}${block.endsWith('\n') ? '' : '\n'}`
  }
  if (typeof input.new_text !== 'string') throw fail('old_text needs new_text.', 'invalid_input')
  if (!input.old_text) throw fail('old_text is empty.', 'invalid_input')
  const first = current.indexOf(input.old_text)
  if (first < 0) throw fail('old_text is not in the file. Copy it exactly from the current text.', 'old_text_not_found')
  if (current.indexOf(input.old_text, first + 1) >= 0) throw fail('old_text appears more than once; include more surrounding text.', 'old_text_not_unique')
  return current.slice(0, first) + input.new_text + current.slice(first + input.old_text.length)
}

// The change the call would make, from the file as it is now: for the approval card and for the write.
export async function previewInstructionUpdate(projectRoot, toolInput = {}, { userDataPath = getUserDataPath() } = {}) {
  const key = String(toolInput.target || '')
  if (!INSTRUCTION_TARGET_LABELS[key]) throw fail('target must be global, agents or project.', 'invalid_input')
  const current = await readInstructionFile(key, { projectFolder: projectRoot, userDataPath })
  return { key, current, next: nextText(current.text, toolInput) }
}

const currentTextNote = current => current.exists
  ? `Its current text:\n--- begin ---\n${current.text}\n--- end ---`
  : 'The file does not exist now.'

// The checks a call must pass before anyone is asked: valid input, and the file as this thread last saw it.
// The model edits what it was given; a file changed since (by the user, another thread or a command) is
// refused with its text as it is now, which then counts as seen, so a redone call can pass.
export async function checkInstructionUpdate(projectRoot, toolInput = {}, { threadId = '', userDataPath = getUserDataPath() } = {}) {
  const preview = await previewInstructionUpdate(projectRoot, toolInput, { userDataPath })
  const { key, current } = preview
  if (preview.next !== current.text) assertInstructionFileWritable(current)
  // A new private file that a rule would include in git again cannot be made private: refused before asking.
  if (key === 'project' && !current.exists && current.git?.reincludedBy) throw instructionFileNotKeptOut(current.git)
  const seen = projectContextSeen(threadId)
  const seenRevision = seen && key in seen ? (seen[key] ?? ABSENT_REVISION) : undefined
  if (seenRevision !== current.revision) {
    noteProjectContextSeen(threadId, key, current.exists ? current.revision : null)
    throw fail(`${INSTRUCTION_TARGET_LABELS[key]} changed since this thread last saw it, so nothing was written. ${currentTextNote(current)}\nRedo the change against this text if it still applies.`,
      'instruction_file_changed')
  }
  return preview
}

export async function updateInstructions(projectRoot, toolInput = {}, options = {}) {
  const userDataPath = options.userDataPath || getUserDataPath()
  const threadId = String(options.threadId || '')
  const { key, current, next } = await checkInstructionUpdate(projectRoot, toolInput, { threadId, userDataPath })
  const label = INSTRUCTION_TARGET_LABELS[key]
  if (next === current.text && current.exists) return { message: `${label} already says this; nothing changed.`, unchanged: true }
  let written
  try {
    written = await writeInstructionFile(key, { projectFolder: projectRoot, userDataPath, content: next, expectedRevision: current.revision })
  } catch (error) {
    if (!(error instanceof InstructionFileConflictError)) throw error
    noteProjectContextSeen(threadId, key, error.current.exists ? error.current.revision : null)
    throw fail(`${label} changed while this change was being written, so nothing was written. ${currentTextNote(error.current)}`, 'instruction_file_changed')
  }
  noteProjectContextSeen(threadId, key, projectContextHash(next))
  recordInstructionFileChange({ filePath: written.path, revision: written.revision, actor: 'model', threadId })
  // A new private file is only written once git keeps it out (instruction-files.mjs refuses otherwise).
  const gitNote = written.git?.state === 'ignored' ? ` It is kept out of git (${written.git.excludeEntry || written.git.source || 'ignored'}).` : ''
  return {
    message: `${current.exists ? 'Changed' : 'Created'} ${label}.${gitNote} Later threads read it at their next message.`,
    instructionUpdate: { key, path: written.path, relativePath: key === 'global' ? '' : path.relative(projectRoot, written.path),
      prevContent: current.text, prevExisted: current.exists, newContent: next },
  }
}
