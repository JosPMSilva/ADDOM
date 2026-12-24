import { toHast } from 'mdast-util-to-hast'
import { markdownParseCache } from '../../../../common/chat/markdown-parse-cache.mjs'
import { sanitizePreviewHref } from '../../editor/editor-markdown-preview-utils.mjs'
import { isTurnVideoMediaType } from '../../../../common/chat/turn-file-media.mjs'

const ATTACHMENT_PREVIEW_PREFIX = 'addom-attachment://attachment/'
const EMPTY_ARTIFACTS = Object.freeze([])
const EMPTY_INLINE_ATTACHMENT_IDS = Object.freeze(Object.assign(new Set(), {
  add() { throw new TypeError('EMPTY_INLINE_ATTACHMENT_IDS is read-only') },
  delete() { throw new TypeError('EMPTY_INLINE_ATTACHMENT_IDS is read-only') },
  clear() { throw new TypeError('EMPTY_INLINE_ATTACHMENT_IDS is read-only') },
}))

function clean(value = '') {
  return String(value || '').trim()
}

function normalizeReference(value = '') {
  const normalized = clean(value)
    .replace(/^file:\/\/\/?/i, '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
  return /^[a-z]:\//i.test(normalized) ? normalized.toLowerCase() : normalized
}

function decodeReference(value = '') {
  try {
    return decodeURIComponent(value)
  } catch {
    // Preserve the literal reference when it is not valid percent-encoding.
    return value
  }
}

function escapeRegExp(value = '') {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// The ways an answer may name the file: its absolute path, project path, or the text it used.
function artifactReferences(artifact = {}) {
  return [
    artifact?.sourcePath,
    artifact?.relativePath,
    ...(Array.isArray(artifact?.references) ? artifact.references : []),
  ].map(clean).filter(Boolean)
}

export function normalizeGeneratedArtifactMarkdownImages(markdown = '', generatedArtifacts = []) {
  let normalized = String(markdown ?? '')
  const artifacts = Array.isArray(generatedArtifacts) ? generatedArtifacts : []
  for (const rawArtifact of artifacts) {
    for (const reference of artifactReferences(rawArtifact)) {
      // Markdown parses a destination with backslashes or spaces only inside <>.
      if (!/[\\ ]/.test(reference)) continue
      const imageDestination = new RegExp(
        `(!\\[[^\\]\\r\\n]*\\]\\()\\s*${escapeRegExp(reference)}\\s*(\\))`,
        'g',
      )
      const portablePath = reference.replace(/\\/g, '/')
      normalized = normalized.replace(imageDestination, `$1<${portablePath}>$2`)
    }
  }
  return normalized
}

export function resolveGeneratedArtifactImage(src = '', generatedArtifacts = []) {
  const source = clean(src)
  if (!source) return null
  const artifacts = Array.isArray(generatedArtifacts) ? generatedArtifacts : []
  // Aliases are literal file paths. Strip URI suffixes before decoding, never from aliases.
  const references = [normalizeReference(decodeReference(source))]
  if (!source.startsWith(ATTACHMENT_PREVIEW_PREFIX)) {
    references.push(normalizeReference(decodeReference(source.replace(/[?#].*$/, ''))))
  }
  const decodedReferenceCount = references.length
  // A model may write a filename's literal percent sequence without URI-escaping it.
  // Prefer decoded URI matches, then try the spelling on disk without decoding again.
  references.push(normalizeReference(source))
  if (!source.startsWith(ATTACHMENT_PREVIEW_PREFIX)) references.push(normalizeReference(source.replace(/[?#].*$/, '')))
  for (const [index, reference] of references.entries()) {
    for (const rawArtifact of artifacts) {
      const artifact = rawArtifact && typeof rawArtifact === 'object' ? rawArtifact : {}
      if (isPdfArtifact(artifact) || isVideoArtifact(artifact)) continue
      const attachmentId = clean(artifact.attachmentId)
      const artifactId = clean(artifact.artifactId)
      const aliases = [
        artifact.previewUrl,
        ...artifactReferences(artifact),
        attachmentId ? `generated-artifact:${attachmentId}` : '',
        attachmentId ? `generated-artifact://${attachmentId}` : '',
        artifactId ? `generated-artifact:${artifactId}` : '',
        artifactId ? `generated-artifact://${artifactId}` : '',
      ].map(normalizeReference).filter(Boolean)
      const matches = aliases.some(alias => alias === reference || (index >= decodedReferenceCount
        // Markdown encodes spaces/Unicode while preserving existing percent sequences.
        && normalizeReference(toHast({ type: 'image', url: alias }).properties.src) === reference))
      if (!matches) continue
      const previewUrl = clean(artifact.previewUrl)
      if (!previewUrl.startsWith(ATTACHMENT_PREVIEW_PREFIX)) return null
      return {
        ...artifact,
        previewUrl,
      }
    }
  }
  return null
}

// Attachment ids of the images the answer already shows inline, so the file strip skips them.
export function collectInlineImageAttachmentIds(markdown = '', generatedArtifacts = []) {
  if (!Array.isArray(generatedArtifacts) || generatedArtifacts.length === 0) return EMPTY_INLINE_ATTACHMENT_IDS
  const ids = new Set()
  // Match the renderer's conversion, including reference definitions and used footnotes.
  const tree = toHast(markdownParseCache.parse('', markdown, { retain: false }))
  const pending = [tree]
  while (pending.length) {
    const node = pending.pop()
    if (node.children) pending.push(...node.children.toReversed())
    const url = node.type === 'element' && node.tagName === 'img' ? node.properties?.src : ''
    if (!url) continue
    const artifact = resolveGeneratedArtifactImage(sanitizePreviewHref(url), generatedArtifacts)
    if (artifact?.attachmentId) ids.add(artifact.attachmentId)
  }
  return ids
}

export function isPdfArtifact(artifact = {}) {
  return clean(artifact?.mediaType).toLowerCase() === 'application/pdf'
}

export function isVideoArtifact(artifact = {}) {
  return isTurnVideoMediaType(artifact?.mediaType)
}

// The images the gallery steps through, in screen order: the answer's inline images, then the strip below it.
export function resolveGalleryImages(generatedArtifacts = [], inlineAttachmentIds = null) {
  const images = (Array.isArray(generatedArtifacts) ? generatedArtifacts : [])
    .filter((artifact) => !isPdfArtifact(artifact) && !isVideoArtifact(artifact) && clean(artifact?.previewUrl).startsWith(ATTACHMENT_PREVIEW_PREFIX))
  const inlineOrder = [...(inlineAttachmentIds || [])]
  const rank = (artifact) => {
    const index = inlineOrder.indexOf(artifact.attachmentId)
    return index < 0 ? inlineOrder.length : index
  }
  return images.map((artifact, index) => ({ artifact, index }))
    .sort((left, right) => rank(left.artifact) - rank(right.artifact) || left.index - right.index)
    .map((entry) => entry.artifact)
}

// Where the answer first names the file, so the strip follows the answer's reading order.
function firstMentionIndex(text = '', artifact = {}) {
  const positions = [...artifactReferences(artifact), clean(artifact?.previewUrl)]
    .map((reference) => reference.replace(/\\/g, '/').replace(/^\.\//, ''))
    .filter(Boolean)
    .map((reference) => text.indexOf(reference))
    .filter((index) => index >= 0)
  return positions.length ? Math.min(...positions) : Number.POSITIVE_INFINITY
}

export function orderArtifactsByMention(markdown = '', generatedArtifacts = []) {
  if (!Array.isArray(generatedArtifacts) || generatedArtifacts.length === 0) return EMPTY_ARTIFACTS
  const text = String(markdown ?? '').replace(/\\/g, '/')
  return generatedArtifacts
    .map((artifact, index) => ({ artifact, index, at: firstMentionIndex(text, artifact) }))
    .sort((left, right) => (left.at === right.at ? left.index - right.index : left.at - right.at))
    .map((entry) => entry.artifact)
}
