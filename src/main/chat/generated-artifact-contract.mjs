import { stageAttachmentFromBytes } from '../attachments/attachment-cache.mjs'
import { isTurnVideoMediaType } from '../../common/chat/turn-file-media.mjs'
import { imageHasAlpha } from '../attachments/image-alpha.mjs'

// 'generated' (the default, provider output) is left implicit.
const ARTIFACT_SOURCES = new Set(['shown', 'named', 'produced'])

// Same limit as the attachment cache.
const MAX_NATIVE_IMAGE_BYTES = 20 * 1024 * 1024
const NATIVE_IMAGE_EXTENSION_BY_MEDIA_TYPE = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
])
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

function clean(value = '') {
  return String(value || '').trim()
}

function sniffNativeImageMediaType(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  return ''
}

// OpenAI image_generation returns the image as base64 in `result`: the AI SDK passes { result },
// the WebSocket transport the raw image_generation_call item.
function nativeImageResult(providerToolOutput = null) {
  const source = providerToolOutput && typeof providerToolOutput === 'object' ? providerToolOutput : {}
  if (clean(source.toolName) !== 'image_generation') return null
  const output = source.output && typeof source.output === 'object' ? source.output : {}
  return Object.prototype.hasOwnProperty.call(output, 'result') ? output.result : null
}

export function decodeNativeImageResult(result = '') {
  const text = typeof result === 'string' ? result.trim() : ''
  if (!text) return { ok: false, error: 'native_image_empty' }
  if (text.length > Math.ceil(MAX_NATIVE_IMAGE_BYTES / 3) * 4) return { ok: false, error: 'native_image_too_large' }
  if (text.length % 4 !== 0 || !BASE64_PATTERN.test(text)) return { ok: false, error: 'native_image_malformed' }
  const bytes = Buffer.from(text, 'base64')
  if (bytes.length === 0) return { ok: false, error: 'native_image_empty' }
  if (bytes.length > MAX_NATIVE_IMAGE_BYTES) return { ok: false, error: 'native_image_too_large' }
  const mediaType = sniffNativeImageMediaType(bytes)
  if (!mediaType) return { ok: false, error: 'native_image_unsupported_format' }
  return { ok: true, bytes, mediaType }
}

// The image is cached as an attachment, so events and the renderer get its size instead of its data.
export function redactProviderToolOutput(providerToolOutput = null) {
  const result = nativeImageResult(providerToolOutput)
  if (result === null) return providerToolOutput
  const output = { ...providerToolOutput.output, resultOmitted: true, resultChars: typeof result === 'string' ? result.length : 0 }
  delete output.result
  return { ...providerToolOutput, output }
}

// Requests after a tool round rebuild the round from ADDOM's history, which has no hosted tool items.
// Without this note the model does not know its images exist and generates them again.
export function describeNativeImageForHistory(providerToolOutput = null, { fileName = '', error = '', artifacts = [] } = {}) {
  const cached = normalizeGeneratedArtifacts(artifacts)
  if (cached.length > 0) {
    const prompt = clean(providerToolOutput?.output?.revised_prompt).slice(0, 400)
    // The tool runs with background "auto" as in Codex, so a prompt that asks for a transparent
    // background can still return an opaque image (with a painted checkerboard).
    const background = clean(providerToolOutput?.output?.background).slice(0, 20)
    const backgroundNote = background && background !== 'transparent'
      ? ` Background: ${JSON.stringify(background)}; the image tool does not guarantee transparency.` : ''
    return `[Recorded generated images, already shown to the user: ${cached.map((image) =>
      `${JSON.stringify(image.fileName)}: attachment_id=${JSON.stringify(image.attachmentId)}`).join('; ')}.${prompt ? ` Prompt used: ${JSON.stringify(prompt)}` : ''}${backgroundNote} Use save_attachment with the attachment_id and a new project path to use an image in the project. Do not copy from protected provider data paths.]`
  }
  if (nativeImageResult(providerToolOutput) === null) return ''
  const output = providerToolOutput.output
  const id = clean(output.id || providerToolOutput.toolCallId)
  const prompt = clean(output.revised_prompt).slice(0, 400)
  const outcome = fileName
    ? `the image is already shown to the user as ${fileName}`
    : `the image could not be shown (${clean(error) || 'generated_artifact_stage_failed'})`
  return `[Recorded provider tool result (image_generation${id ? ` ${id}` : ''}): ${outcome}.${prompt ? ` Prompt used: ${prompt}` : ''}]`
}

export function normalizeGeneratedArtifacts(values = []) {
  const source = Array.isArray(values) ? values : []
  const seen = new Map()
  const artifacts = []
  for (const raw of source) {
    const value = raw && typeof raw === 'object' ? raw : {}
    const attachmentId = clean(value.attachmentId)
    const previewUrl = clean(value.previewUrl)
    const mediaType = clean(value.mediaType).toLowerCase()
    // Images need a cached preview; a PDF is opened with the user's app, so it has none.
    const video = isTurnVideoMediaType(mediaType)
    const kind = mediaType === 'application/pdf' || video ? 'file' : 'image'
    if (!attachmentId || ((kind === 'image' || video) && !previewUrl.startsWith('addom-attachment://attachment/'))) continue
    const contentHash = /^[a-f0-9]{64}$/.test(clean(value.contentHash)) ? value.contentHash : ''
    // One picture can be listed by its attachment alone and again with its content's hash.
    const contentKey = contentHash ? `${mediaType}:${contentHash}` : ''
    const previous = seen.get(attachmentId) || (contentKey && seen.get(contentKey))
    // This entry can show that two listed apart are the same picture.
    const twin = previous && contentKey ? seen.get(contentKey) : null
    if (twin && twin !== previous) {
      artifacts.splice(artifacts.indexOf(twin), 1)
      for (const [key, artifact] of seen) if (artifact === twin) seen.set(key, previous)
      previous.references = [...new Set([...(previous.references || []), ...(twin.references || []),
        twin.sourcePath, twin.relativePath, twin.fileName].filter(Boolean))].slice(0, 8)
      previous.caption ||= twin.caption
    }
    if (previous) {
      seen.set(attachmentId, previous)
      if (contentKey) {
        seen.set(contentKey, previous)
        previous.contentHash ||= contentHash
      }
      previous.references = [...new Set([...(previous.references || []), ...(value.references || []),
        value.sourcePath, value.relativePath, value.fileName].map(clean).filter(Boolean))].slice(0, 8)
      if (!previous.caption && clean(value.caption)) previous.caption = clean(value.caption).slice(0, 200)
      continue
    }
    const source = ARTIFACT_SOURCES.has(clean(value.source)) ? clean(value.source) : 'generated'
    const references = Array.isArray(value.references)
      ? value.references.map(clean).filter(Boolean).slice(0, 8)
      : []
    artifacts.push({
      artifactId: clean(value.artifactId) || `generated:${attachmentId}`,
      attachmentId,
      toolCallId: clean(value.toolCallId),
      toolName: clean(value.toolName),
      sourcePath: clean(value.sourcePath),
      kind,
      mediaType: mediaType || 'image/png',
      fileName: clean(value.fileName),
      sizeBytes: Math.max(0, Number(value.sizeBytes || 0) || 0),
      ...(contentHash ? { contentHash } : {}),
      previewUrl: kind === 'image' || video ? previewUrl : '',
      ...(source !== 'generated' ? { source } : {}),
      ...(clean(value.relativePath) ? { relativePath: clean(value.relativePath) } : {}),
      ...(references.length > 0 ? { references } : {}),
      ...(clean(value.caption) ? { caption: clean(value.caption).slice(0, 200) } : {}),
      ...(clean(value.prompt) ? { prompt: clean(value.prompt).slice(0, 400) } : {}),
      ...(value.opaque === true ? { opaque: true } : {}),
    })
    seen.set(attachmentId, artifacts.at(-1))
    if (contentKey) seen.set(contentKey, artifacts.at(-1))
  }
  return artifacts
}

// Files the turn showed or named are previews of project files, not evidence that the turn ran anything.
export function hasProviderGeneratedArtifacts(values = []) {
  return (Array.isArray(values) ? values : []).some((value) => !ARTIFACT_SOURCES.has(clean(value?.source)))
}

export async function stageGeneratedArtifactsFromProviderOutput({
  projectId = '',
  threadId = '',
  turnId = '',
  providerToolOutput = null,
} = {}) {
  const source = providerToolOutput && typeof providerToolOutput === 'object'
    ? providerToolOutput
    : {}
  const artifacts = []
  const errors = []
  const nativeResult = nativeImageResult(source)
  if (nativeResult !== null) {
    const decoded = decodeNativeImageResult(nativeResult)
    const staged = decoded.ok
      ? await stageAttachmentFromBytes({
        projectId,
        threadId,
        turnId,
        kind: 'image',
        mediaType: decoded.mediaType,
        fileName: `generated-image.${NATIVE_IMAGE_EXTENSION_BY_MEDIA_TYPE.get(decoded.mediaType)}`,
        bytes: decoded.bytes,
      })
      : { ok: false, error: decoded.error }
    if (staged?.ok && staged?.descriptor) {
      artifacts.push({
        ...staged.descriptor,
        artifactId: `generated:${staged.descriptor.attachmentId}`,
        toolCallId: clean(source.toolCallId),
        toolName: clean(source.toolName),
        // Kept so a later turn can tell the model what each image shows.
        ...(clean(source.output?.revised_prompt) ? { prompt: clean(source.output.revised_prompt).slice(0, 400) } : {}),
        ...(imageHasAlpha(decoded.bytes, decoded.mediaType) === false ? { opaque: true } : {}),
      })
    } else {
      errors.push({ error: clean(staged?.error) || 'generated_artifact_stage_failed' })
    }
  }
  return {
    artifacts: normalizeGeneratedArtifacts(artifacts),
    errors,
  }
}
