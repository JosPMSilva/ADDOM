import fs from 'node:fs/promises'
import path from 'node:path'
import { ensureNoSymlinkSegments, resolveToolPath, statIfExists, toPosixRel } from './file-tools-path-utils.mjs'
import { resolveBrowserCaptureFile } from './browser-capture-dir.mjs'
import { resolveTurnFileMediaType } from '../../common/chat/turn-file-media.mjs'
import { createAddomDataProtectedError, isAddomAttachmentMirrorPath } from './addom-data-paths.mjs'

export const SHOWABLE_FILE_MAX_BYTES = 20 * 1024 * 1024
const MAX_CAPTION_LENGTH = 200

export function resolveShowableMediaType(filePath = '') {
  return resolveTurnFileMediaType(filePath)
}

// The current thread's own attachment copy at this path, or null. Other threads' copies are refused.
async function resolveThreadAttachmentFile(requestedPath, { projectRoot, threadId, addomDataGuard }) {
  const candidate = path.isAbsolute(requestedPath)
    ? path.resolve(requestedPath)
    : projectRoot ? path.resolve(projectRoot, requestedPath) : ''
  if (!candidate) return null
  if (!isAddomAttachmentMirrorPath(candidate, addomDataGuard ? { guard: addomDataGuard } : undefined)) return null
  const { resolveCurrentThreadAttachmentRead } = await import('../attachments/attachment-agent-mirror.mjs')
  const attachment = await resolveCurrentThreadAttachmentRead(candidate, { threadId, projectFolder: projectRoot })
  if (!attachment) throw createAddomDataProtectedError()
  return { ...attachment, absolutePath: candidate }
}

// Shows media to the user under the final answer: project files, the screenshots and recordings
// ADDOM's browser tool saved and the current thread's attachments; the tool takes no other host access.
export async function showFile(projectRoot, toolInput = {}, options = {}) {
  const requestedPath = String(toolInput?.path || '').trim()
  if (!requestedPath) throw new Error('path is required.')
  const mediaType = resolveShowableMediaType(requestedPath)
  if (!mediaType) {
    throw new Error(`show_file shows images (png, jpg, webp, gif, svg), PDFs and videos (mp4, webm, ogv) only: ${requestedPath}`)
  }
  const attachment = await resolveThreadAttachmentFile(requestedPath, {
    projectRoot,
    threadId: String(options?.threadId || ''),
    addomDataGuard: options?.addomDataGuard,
  })
  if (attachment) {
    return {
      status: 'shown',
      path: attachment.fileName,
      kind: mediaType.startsWith('image/') ? 'image' : 'file',
      mediaType,
      attachmentId: attachment.attachmentId,
      caption: String(toolInput?.caption || '').trim().slice(0, MAX_CAPTION_LENGTH),
      guidance: 'The user sees this attachment under your final answer. Do not paste its contents.',
    }
  }
  const capturePath = await resolveBrowserCaptureFile(requestedPath)
  const absolutePath = capturePath || resolveToolPath(projectRoot, requestedPath)
  const relativePath = capturePath
    ? path.basename(capturePath)
    : toPosixRel(path.relative(path.resolve(projectRoot), absolutePath))
  if (!capturePath) await ensureNoSymlinkSegments(fs, projectRoot, relativePath, 'show')
  const stat = await statIfExists(fs, absolutePath)
  if (!stat) throw new Error(`File not found: ${requestedPath}`)
  if (!stat.isFile()) throw new Error(`"${requestedPath}" is not a file.`)
  if (stat.size > SHOWABLE_FILE_MAX_BYTES) throw new Error(`File too large to show (> 20 MB): ${requestedPath}`)
  return {
    status: 'shown',
    path: relativePath,
    kind: mediaType.startsWith('image/') ? 'image' : 'file',
    mediaType,
    sizeBytes: stat.size,
    caption: String(toolInput?.caption || '').trim().slice(0, MAX_CAPTION_LENGTH),
    guidance: 'The user sees this file under your final answer. Do not paste its contents. If you change what it shows, show the new version too.',
  }
}
