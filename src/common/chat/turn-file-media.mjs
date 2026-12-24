const MEDIA_TYPES = new Map([
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'], ['.gif', 'image/gif'], ['.svg', 'image/svg+xml'],
  ['.pdf', 'application/pdf'], ['.mp4', 'video/mp4'], ['.webm', 'video/webm'], ['.ogv', 'video/ogg'],
])

export function resolveTurnFileMediaType(filePath = '') {
  const extension = String(filePath || '').match(/\.[^./\\]+$/)?.[0]?.toLowerCase() || ''
  return MEDIA_TYPES.get(extension) || ''
}

export function isTurnVideoMediaType(mediaType = '') {
  return ['video/mp4', 'video/webm', 'video/ogg'].includes(String(mediaType || '').toLowerCase())
}
