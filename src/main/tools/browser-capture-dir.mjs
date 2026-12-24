import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

export function browserScreenshotDir() {
  return path.join(tmpdir(), 'addom-browser-screenshots')
}

// Outside the project, like the screenshots, so a recording never shows up as a change in Git.
export function browserRecordingDir() {
  return path.join(tmpdir(), 'addom-browser-recordings')
}

const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b

// A screenshot or recording ADDOM's browser tool saved: a plain file directly inside one of its two
// folders. show_file and the turn's file staging accept it although it lies outside the project.
export async function resolveBrowserCaptureFile(requestedPath = '') {
  const value = String(requestedPath || '').trim()
  if (!value || !path.isAbsolute(value)) return ''
  try {
    const parent = await fs.realpath(path.dirname(value))
    const folders = await Promise.all([browserScreenshotDir(), browserRecordingDir()]
      .map(folder => fs.realpath(folder).catch(() => '')))
    if (!folders.some(folder => folder && samePath(folder, parent))) return ''
    const filePath = path.join(parent, path.basename(value))
    const stat = await fs.lstat(filePath)
    return stat.isFile() && !stat.isSymbolicLink() ? filePath : ''
  } catch {
    return ''
  }
}
