// Provider-documented pixel limits for native image input. These are hard request
// limits: the provider rejects the whole turn when one image exceeds them.
// Anthropic: 8000 px per side, and 2000 px per side once a request carries more
// than 20 images. Providers without an entry have no dimension limit in ADDOM.
const PROVIDER_IMAGE_DIMENSION_LIMITS = Object.freeze({
  anthropic: Object.freeze({ maxSidePx: 8000, manyImagesThreshold: 20, manyImagesMaxSidePx: 2000 }),
})

// Raster formats the renderer can decode to check dimensions. Other image types (SVG, HEIC) pass
// through unchanged.
const DECODABLE_IMAGE_MEDIA_TYPES = Object.freeze(new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/avif',
]))
const DECODABLE_IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|bmp|avif)$/i

export function resolveImageDimensionLimit({ providerId = '', modelId = '', imageCount = 0 } = {}) {
  const route = String(providerId || '').trim().toLowerCase()
  // OpenRouter's canonical model IDs carry their upstream provider namespace.
  const owner = route === 'openrouter' ? String(modelId).split('/')[0].toLowerCase() : route
  const limits = PROVIDER_IMAGE_DIMENSION_LIMITS[owner]
  if (!limits) return 0
  if (limits.manyImagesThreshold && Number(imageCount) > limits.manyImagesThreshold) return limits.manyImagesMaxSidePx
  return limits.maxSidePx
}

export function isDecodableImageAttachment({ mediaType = '', fileName = '' } = {}) {
  const type = String(mediaType || '').trim().toLowerCase()
  if (type) return DECODABLE_IMAGE_MEDIA_TYPES.has(type)
  return DECODABLE_IMAGE_EXTENSION.test(String(fileName || ''))
}

// Returns the size an image must be scaled to so that neither side exceeds maxSidePx,
// keeping the aspect ratio; null when it already fits or no limit applies.
export function planImageDownscale({ width = 0, height = 0, maxSidePx = 0 } = {}) {
  const w = Number(width), h = Number(height), limit = Number(maxSidePx)
  if (!(limit > 0) || !(w > 0) || !(h > 0)) return null
  const longest = Math.max(w, h)
  if (longest <= limit) return null
  const scale = limit / longest
  return {
    width: Math.max(1, Math.min(limit, Math.floor(w * scale))),
    height: Math.max(1, Math.min(limit, Math.floor(h * scale))),
  }
}
