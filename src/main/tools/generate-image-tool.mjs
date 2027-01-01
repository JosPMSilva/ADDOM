import { readCachedAttachmentBase64, stageAttachmentFromBytes } from '../attachments/attachment-cache.mjs'
import { projectIdForThread } from '../attachments/thread-project.mjs'
import { decodeNativeImageResult } from '../chat/generated-artifact-contract.mjs'
import { getSettings } from '../settings.mjs'
import { normalizeOpenAIProviderRuntimeSettings } from '../../common/api-clients/openai-runtime-types.mjs'
import * as vault from '../vault.mjs'

// The ChatGPT plan route cannot generate images: token sharing accepts only web_search and
// developer tools, and its token is refused by /v1/images
// (developers.openai.com/siwc/token-sharing-open-source/preview-limitations, read 2026-11-11).
// Read again 2026-12-26: image generation is still under its unsupported tools. Other providers' models have
// no image tool here either. This tool makes the image with the user's saved OpenAI API key instead, through the Images API
// (developers.openai.com/api/reference/resources/images/methods/generate and .../edit, read
// 2026-11-11), which the image generation guide names for one image from one prompt.
export const GENERATE_IMAGE_TOOL_NAME = 'generate_image'
const GENERATIONS_ENDPOINT = 'https://api.openai.com/v1/images/generations'
const EDITS_ENDPOINT = 'https://api.openai.com/v1/images/edits'
// The 2.6 models replace the image models OpenAI retires on 2026-12-01 and 2027-02-10
// (developers.openai.com/api/docs/deprecations). They cost the same; the image generation guide
// gives Flare to fast everyday generation and Sunburst to work where editing precision matters.
export const GENERATE_IMAGE_MODEL = 'gpt-image-2.6-flare'
export const EDIT_IMAGE_MODEL = 'gpt-image-2.6-sunburst'
// The edits endpoint takes 1-16 images, each an image_url of at most 20,971,520 characters.
export const MAX_EDIT_IMAGES = 16
const MAX_IMAGE_URL_CHARS = 20_971_520
const EXTENSION_BY_MEDIA_TYPE = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const EDITABLE_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const IMAGE_REQUEST_LIMIT_MS = 5 * 60 * 1000

function clean(value = '') {
  return String(value ?? '').trim()
}

async function readErrorMessage(response) {
  const body = await response.json().catch(() => null)
  return clean(body?.error?.message).slice(0, 600) || `HTTP ${response.status}`
}

// Each source image is read from this thread's attachment cache and sent as a data URL.
async function readSourceImages(attachmentIds, scope, readAttachment) {
  const images = []
  for (const attachmentId of attachmentIds) {
    const read = await readAttachment(attachmentId, scope)
    if (!read?.ok) throw new Error(`Image ${attachmentId} is not available in this thread (${clean(read?.error) || 'attachment_unavailable'}). Use an id from the thread attachments or a generate_image result.`)
    if (!EDITABLE_MEDIA_TYPES.has(read.mediaType)) throw new Error(`Image ${attachmentId} is ${read.mediaType || 'not an image'}; generate_image edits png, jpeg and webp images only.`)
    const imageUrl = `data:${read.mediaType};base64,${read.base64}`
    if (imageUrl.length > MAX_IMAGE_URL_CHARS) throw new Error(`Image ${attachmentId} is too large to send for editing.`)
    images.push({ image_url: imageUrl })
  }
  return images
}

export async function generateImage(_projectRoot, input = {}, options = {}, {
  fetchImpl = globalThis.fetch,
  getKey = vault.getKey,
  readSettings = getSettings,
  stageBytes = stageAttachmentFromBytes,
  readAttachment = readCachedAttachmentBase64,
  resolveProjectId = projectIdForThread,
} = {}) {
  const threadId = clean(options.threadId)
  if (!threadId) throw new Error('generate_image requires the current thread.')
  const apiKey = clean(getKey('openai'))
  if (!apiKey) throw new Error('generate_image needs an OpenAI API key. Ask the user to add one in Settings; the ChatGPT plan cannot generate images.')
  const projectId = clean(resolveProjectId(threadId))
  if (!projectId) throw new Error('generate_image requires a thread in an open project.')
  const settings = normalizeOpenAIProviderRuntimeSettings(readSettings()?.providerRuntimeSettings?.openai || {})
  const sourceIds = [...new Set((Array.isArray(input.images) ? input.images : []).map(clean).filter(Boolean))]
  if (sourceIds.length > MAX_EDIT_IMAGES) throw new Error(`generate_image takes at most ${MAX_EDIT_IMAGES} source images.`)
  const editing = sourceIds.length > 0
  const background = clean(input.background) || 'auto'
  // The model picks quality and format for the task; the image settings are the defaults.
  const requestedFormat = clean(input.format) || settings.imageGenerationOutputFormat
  // A transparent background needs png or webp.
  const outputFormat = background === 'transparent' && requestedFormat === 'jpeg' ? 'png' : requestedFormat
  const model = editing ? EDIT_IMAGE_MODEL : GENERATE_IMAGE_MODEL
  const body = {
    model,
    prompt: clean(input.prompt),
    ...(editing ? { images: await readSourceImages(sourceIds, { projectId, threadId }, readAttachment) } : {}),
    n: 1,
    size: clean(input.size) || 'auto',
    quality: clean(input.quality) || settings.imageGenerationQuality,
    output_format: outputFormat,
    background,
    ...(clean(input.complexity) ? { complexity: clean(input.complexity) } : {}),
  }
  // A request that never answers would hold the turn; a cancel by the user still ends it at once.
  const limit = AbortSignal.timeout(IMAGE_REQUEST_LIMIT_MS)
  let result
  try {
    const response = await fetchImpl(editing ? EDITS_ENDPOINT : GENERATIONS_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.any([options.signal, limit].filter(Boolean)),
    })
    if (!response.ok) {
      throw new Error(`OpenAI Images API refused the request (${response.status}): ${await readErrorMessage(response)}`)
    }
    result = await response.json()
  } catch (error) {
    if (limit.aborted && !options.signal?.aborted) throw new Error('OpenAI did not return the image within 5 minutes.')
    throw error
  }
  const decoded = decodeNativeImageResult(result?.data?.[0]?.b64_json)
  if (!decoded.ok) throw new Error(`OpenAI returned no usable image (${decoded.error}).`)
  const fileName = `${editing ? 'edited' : 'generated'}-image.${EXTENSION_BY_MEDIA_TYPE[decoded.mediaType]}`
  const staged = await stageBytes({
    projectId, threadId, turnId: clean(options.turnId), kind: 'image', mediaType: decoded.mediaType, fileName, bytes: decoded.bytes,
  })
  if (!staged?.ok || !staged.descriptor) throw new Error(`The image was made but could not be cached (${clean(staged?.error) || 'stage_failed'}).`)
  return `Image ${editing ? 'edited' : 'generated'} with ${model} (quality ${body.quality}, ${outputFormat}) on the user's OpenAI API key: ${JSON.stringify(fileName)}, attachment_id="${staged.descriptor.attachmentId}". `
    + 'The user sees it under your final answer. To change it, call generate_image with this attachment_id in images. To show it in a mockup, name it there as attachment: followed by this attachment_id. To use it in the project, call save_attachment with this attachment_id and a project path that keeps the extension.'
}

// The attachment IDs of the images generate_image cached in this turn, read from its own result text.
export function generatedImageAttachmentIds(turnToolResults = []) {
  const ids = []
  for (const entry of Array.isArray(turnToolResults) ? turnToolResults : []) {
    if (clean(entry?.toolName) !== GENERATE_IMAGE_TOOL_NAME || entry?.isError === true) continue
    const id = /attachment_id="(att_[\w-]+)"/.exec(String(entry?.result ?? ''))?.[1]
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}
