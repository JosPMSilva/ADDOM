import fs from 'node:fs/promises'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import path from 'node:path'
import { stageAttachmentFromLocalFile } from '../attachments/attachment-local-file-staging.mjs'
import { classifyPathAccess } from '../tools/path-guards.mjs'
import { toPosixRel } from '../tools/file-tools-path-utils.mjs'
import { SHOWABLE_FILE_MAX_BYTES } from '../tools/show-file-tool.mjs'
import { resolveTurnFileMediaType } from '../../common/chat/turn-file-media.mjs'
import { resolveBrowserCaptureFile } from '../tools/browser-capture-dir.mjs'
import { normalizeGeneratedArtifacts } from './generated-artifact-contract.mjs'
import { statCachedAttachment } from '../attachments/attachment-cache.mjs'
import { resolveCurrentThreadAttachmentRead } from '../attachments/attachment-agent-mirror.mjs'
import { isAddomAttachmentMirrorPath, isAddomDataPath } from '../tools/addom-data-paths.mjs'
import { generatedImageAttachmentIds } from '../tools/generate-image-tool.mjs'

// A turn previews at most this many project files under its answer.
export const MAX_TURN_FILE_ARTIFACTS = 12
const markdownParser = unified().use(remarkParse)

function clean(value = '') {
  return String(value || '').trim()
}

function stripReference(value = '') {
  let reference = clean(value).replace(/^file:\/\/\/?/i, '')
  if (!reference || /^[a-z][a-z0-9+.-]*:\/\//i.test(reference) || /^data:/i.test(reference)) return ''
  reference = reference.replace(/[?#].*$/, '')
  try {
    reference = decodeURIComponent(reference)
  } catch {
    // Keep a reference that is not valid percent-encoding as written.
  }
  return resolveTurnFileMediaType(reference) ? reference : ''
}

// Explicit Markdown images request publication; links and filename mentions do not.
export function collectInlineImageReferences(text = '') {
  const source = String(text ?? '')
  const references = []
  const add = (value) => {
    const reference = stripReference(value)
    if (reference && !references.includes(reference)) references.push(reference)
  }
  const tree = markdownParser.parse(source)
  const definitions = new Map(), images = [], pending = [tree]
  while (pending.length) {
    const node = pending.pop()
    if (node.type === 'definition') definitions.set(node.identifier, node.url)
    if (node.type === 'image' || node.type === 'imageReference') images.push(node)
    if (node.children) pending.push(...node.children.toReversed())
  }
  for (const image of images) add(image.url || definitions.get(image.identifier))
  return references
}

function collectShownFileRequests(turnToolResults = []) {
  const requests = []
  for (const entry of Array.isArray(turnToolResults) ? turnToolResults : []) {
    if (clean(entry?.toolName) !== 'show_file' || entry?.isError === true) continue
    const reference = clean(entry?.input?.path)
    if (reference) requests.push({ reference, source: 'shown', caption: clean(entry?.input?.caption).slice(0, 200) })
  }
  return requests
}

function collectProducedFileRequests(turnToolResults = []) {
  const requests = []
  for (const entry of Array.isArray(turnToolResults) ? turnToolResults : []) {
    if (entry?.isError === true) continue
    const changes = Array.isArray(entry?.fileChanges) ? entry.fileChanges : entry?.fileChange ? [entry.fileChange] : []
    for (const change of changes) {
      if (!['create', 'created', 'modify', 'modified', 'rename', 'renamed', 'applied'].includes(change?.changeType)) continue
      const reference = clean(change.filePath)
      if (resolveTurnFileMediaType(reference)) requests.push({ reference, source: 'produced', caption: '' })
    }
  }
  return requests
}

async function resolveShowableFile(projectFolder = '', reference = '') {
  const capturePath = await resolveBrowserCaptureFile(reference)
  if (capturePath) {
    const stat = await fs.stat(capturePath).catch(() => null)
    if (!stat?.isFile() || stat.size <= 0 || stat.size > SHOWABLE_FILE_MAX_BYTES) return null
    return { absolutePath: capturePath, relativePath: path.basename(capturePath) }
  }
  try {
    const access = classifyPathAccess(projectFolder, reference)
    if (!access.withinLogicalRoot || !access.withinRealRoot) return null
    if (isAddomDataPath(access.absolutePath)) return null
    const stat = await fs.stat(access.absolutePath)
    if (!stat.isFile() || stat.size <= 0 || stat.size > SHOWABLE_FILE_MAX_BYTES) return null
    return {
      absolutePath: access.absolutePath,
      relativePath: toPosixRel(path.relative(path.resolve(projectFolder), access.absolutePath)),
    }
  } catch {
    return null
  }
}

function identityOf(filePath = '') {
  return process.platform === 'win32' ? filePath.toLowerCase() : filePath
}

/**
 * Stage the project media this turn produced, showed (show_file) or explicitly embedded,
 * so they render like generated images. Outside the project only browser-tool screenshots and the
 * thread's own attachments (shown as themselves) are staged.
 */
export async function stageTurnFileArtifacts({
  projectFolder = '',
  projectId = '',
  threadId = '',
  turnId = '',
  assistantText = '',
  turnToolResults = [],
  existingArtifacts = [],
  stageFile = stageAttachmentFromLocalFile,
  statAttachment = statCachedAttachment,
  resolveThreadAttachment = resolveCurrentThreadAttachmentRead,
} = {}) {
  if (!clean(projectFolder) || !clean(projectId) || !clean(threadId)) return []
  // generate_image already cached its images in this thread; they show like hosted ones.
  const generated = []
  for (const attachmentId of generatedImageAttachmentIds(turnToolResults)) {
    const found = await statAttachment(attachmentId, { projectId, threadId })
    if (found?.ok && found.attachment) {
      generated.push({ ...found.attachment, artifactId: `generated:${attachmentId}`, toolName: 'generate_image' })
    }
  }
  const requests = [
    ...collectShownFileRequests(turnToolResults),
    ...collectInlineImageReferences(assistantText).map((reference) => ({ reference, source: 'named', caption: '' })),
    ...collectProducedFileRequests(turnToolResults),
  ]
  const byFile = new Map()
  for (const existing of Array.isArray(existingArtifacts) ? existingArtifacts : []) {
    const sourcePath = clean(existing?.sourcePath)
    if (sourcePath) byFile.set(identityOf(path.resolve(sourcePath)), null)
  }
  const staged = []
  for (const request of requests) {
    // The thread's own attachment shows as itself; it is not copied again.
    const shownCandidate = request.source === 'shown'
      ? (path.isAbsolute(request.reference) ? path.resolve(request.reference) : path.resolve(projectFolder, request.reference))
      : ''
    if (shownCandidate && isAddomAttachmentMirrorPath(shownCandidate)) {
      const own = await resolveThreadAttachment(shownCandidate, { threadId, projectFolder })
      const found = own && await statAttachment(own.attachmentId, { projectId, threadId })
      if (found?.ok && found.attachment) {
        const identity = identityOf(shownCandidate)
        if (!byFile.has(identity) && staged.length < MAX_TURN_FILE_ARTIFACTS) {
          const artifact = { ...found.attachment, artifactId: `shown:${own.attachmentId}`, toolName: 'show_file',
            references: [request.reference], source: 'shown', caption: request.caption }
          byFile.set(identity, artifact)
          staged.push(artifact)
        }
      }
      continue
    }
    const file = await resolveShowableFile(projectFolder, request.reference)
    if (!file) continue
    const identity = identityOf(file.absolutePath)
    if (byFile.has(identity)) {
      const known = byFile.get(identity)
      if (known && !known.references.includes(request.reference)) known.references.push(request.reference)
      continue
    }
    if (staged.length >= MAX_TURN_FILE_ARTIFACTS) continue
    const mediaType = resolveTurnFileMediaType(file.absolutePath)
    if (!mediaType) continue
    const kind = mediaType.startsWith('image/') ? 'image' : 'file'
    const result = await stageFile({
      projectId,
      threadId,
      turnId,
      sourcePath: file.absolutePath,
      kind,
      mediaType,
      fileName: path.basename(file.absolutePath),
    })
    if (!result?.ok || !result?.descriptor) {
      byFile.set(identity, null)
      continue
    }
    const artifact = {
      ...result.descriptor,
      kind,
      mediaType,
      artifactId: `${request.source}:${result.descriptor.attachmentId}`,
      toolName: request.source === 'shown' ? 'show_file' : '',
      sourcePath: file.absolutePath,
      relativePath: file.relativePath,
      references: [request.reference],
      source: request.source,
      caption: request.caption,
    }
    byFile.set(identity, artifact)
    staged.push(artifact)
  }
  return normalizeGeneratedArtifacts([...generated, ...staged])
}
