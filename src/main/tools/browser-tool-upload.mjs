import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'

import { browserInputError } from './browser-element-approval.mjs'
import { safePath } from './path-guards.mjs'

// Up to this size the approved bytes themselves go to the page. They travel in one driver message,
// a third larger than the file; a larger file is read from disk by the browser instead.
export const MAX_INLINE_UPLOAD_BYTES = 20 * 1024 * 1024

// Read in pieces: an upload can be larger than memory allows.
async function sha256OfFile(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

/**
 * Has the browser read a large file from disk without showing the page anything unchecked. The file goes to
 * a spare field outside the page first; `verify` then compares it with the approved one, and only then does
 * the real field get it. The browser refuses to read it if it is edited after that.
 */
export async function attachFileFromDisk(element, filePath, verify, { timeout, signal } = {}) {
  const spare = (await element.evaluateHandle((node) => Object.assign(node.ownerDocument.createElement('input'), { type: 'file' }))).asElement()
  try {
    await spare.setInputFiles(filePath, { timeout, signal })
    await verify()
    signal?.throwIfAborted()
    await element.evaluate((node, from) => {
      const field = node.tagName === 'LABEL' ? node.control : node
      if (!field?.isConnected || field.type !== 'file') throw new Error('The file field is gone from the page.')
      const files = new DataTransfer()
      for (const file of from.files) files.items.add(file)
      field.files = files.files
      for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true, composed: true }))
    }, spare)
  } finally { await spare.dispose().catch(() => {}) }
}

export async function resolveBrowserUploadFile(projectRoot, input = {}) {
  if (!String(projectRoot || '').trim()) throw new Error('A project root is required for browser uploads.')
  const requestedPath = String(input.path || '').trim()
  const selector = String(input.selector || '').trim()
  if (!requestedPath) throw browserInputError('path is required for the upload_file action.')
  // File read permission is not permission to disclose files outside the project.
  const absolutePath = safePath(projectRoot, requestedPath)
  const resolvedPath = await fs.realpath(absolutePath).catch((error) => {
    throw error?.code === 'ENOENT' ? browserInputError(`File not found: ${requestedPath}`) : error
  })
  const realPath = safePath(projectRoot, resolvedPath)
  const stat = await fs.stat(realPath)
  if (!stat.isFile()) throw browserInputError('upload_file requires a regular file inside the project root.')
  // Size and mtime can be kept equal by a rewrite; the approval is bound to the bytes themselves.
  const sha256 = await sha256OfFile(realPath)
  return { absolutePath, realPath, selector, size: stat.size, modifiedAtMs: stat.mtimeMs, sha256 }
}
