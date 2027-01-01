import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { MAX_MOCKUP_FILES_BYTES, mockupFileReferences, shortenMockupData } from '../../common/chat/mockup-spec.mjs'
import { readCachedAttachmentBase64 } from '../attachments/attachment-cache.mjs'
import { projectIdForThread } from '../attachments/thread-project.mjs'
import { classifyPathAccess } from '../tools/path-guards.mjs'

const TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.avif': 'image/avif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
}

// The mockup's frame rewrites the word srcdoc wherever it stands, so the data never spells it.
const dataUrl = (type, base64) => `data:${type};base64,${base64.replace(/srcdo(c)/gi, (word, last) => `${word.slice(0, 5)}%${last.charCodeAt(0).toString(16)}`)}`

/** An image of this chat only: one the user attached or an agent generated. */
async function readChatImage(attachmentId, room, { threadId, readAttachment, resolveProjectId }) {
  const projectId = resolveProjectId(threadId)
  const read = projectId ? await readAttachment(attachmentId, { projectId, threadId }).catch(() => null) : null
  if (!read?.ok || !Object.values(TYPES).includes(read.mediaType) || read.sizeBytes > room) return null
  return { size: read.sizeBytes, url: dataUrl(read.mediaType, read.base64) }
}

async function readAsset(projectRoot, name, room) {
  try {
    const access = classifyPathAccess(projectRoot, decodeURIComponent(name))
    const type = TYPES[path.extname(access.absolutePath).toLowerCase()]
    // A link may not lend a picture's name to another kind of file.
    if (!type || type !== TYPES[path.extname(access.realTargetPath).toLowerCase()]) return null
    if (!access.withinLogicalRoot || !access.withinRealRoot) return null
    const stat = await fs.stat(access.realTargetPath)
    if (!stat.isFile() || stat.size > room) return null
    const data = await fs.readFile(access.realTargetPath)
    return { size: data.length, url: dataUrl(type, data.toString('base64')) }
  } catch {
    return null
  }
}

/** Puts the project's images and fonts, and this chat's images, into a mockup, which can read no files itself. A missing one stays as written. */
export async function embedMockupFiles(html = '', projectRoot = '', chat = {}) {
  const chatSource = { threadId: '', readAttachment: readCachedAttachmentBase64, resolveProjectId: projectIdForThread, ...chat }
  const source = String(html || '')
  const files = new Map()
  let room = MAX_MOCKUP_FILES_BYTES
  for (const [, file, attachmentId] of source.matchAll(mockupFileReferences())) {
    const name = file || attachmentId
    if (files.has(name)) continue
    const asset = file ? await readAsset(projectRoot, file, room) : await readChatImage(attachmentId, room, chatSource)
    files.set(name, asset?.url || '')
    room -= asset?.size || 0
  }
  return source.replace(mockupFileReferences(), (whole, file, attachmentId) => files.get(file || attachmentId) || whole)
}

/**
 * Writes a mockup as a page of its own, outside the project, with its large pictures and fonts as files beside it.
 * The folder is named by the mockup's content and holds nothing else, so the browser may read all of it.
 */
export async function writeMockupPage(html = '', parent = path.join(os.tmpdir(), 'addom-mockups')) {
  const root = path.join(parent, createHash('sha256').update(html).digest('hex').slice(0, 24))
  const files = []
  const page = shortenMockupData(html, (type, base64) => {
    const extension = Object.keys(TYPES).find((key) => TYPES[key] === type)
    if (!extension) return ''
    files.push([`${files.length + 1}${extension}`, Buffer.from(base64, 'base64')])
    return files.at(-1)[0]
  })
  await fs.mkdir(root, { recursive: true })
  for (const [name, data] of files) await fs.writeFile(path.join(root, name), data)
  await fs.writeFile(path.join(root, 'index.html'), page)
  return { root, relPath: 'index.html' }
}
