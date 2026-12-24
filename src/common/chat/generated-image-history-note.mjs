// Later turns are rebuilt from saved history, which keeps only the reply text. A reply whose
// images came from the provider's image tool would otherwise reach the model empty or without
// them, so "change the second one" has nothing to refer to.
const SHOWN_FILE_SOURCES = new Set(['shown', 'named', 'produced'])
const MAX_NOTED_IMAGES = 12

function clean(value = '') {
  return String(value || '').trim()
}

export function describeGeneratedImagesForHistory(artifacts = []) {
  const images = (Array.isArray(artifacts) ? artifacts : [])
    .filter((artifact) => artifact?.kind === 'image' && !SHOWN_FILE_SOURCES.has(clean(artifact.source)))
  if (images.length === 0) return ''
  const lines = images.slice(0, MAX_NOTED_IMAGES).map((image, index) => {
    const prompt = clean(image.prompt).slice(0, 400)
    return `${index + 1}. ${clean(image.fileName) || 'image'}${image.attachmentId ? `, attachment_id=${JSON.stringify(image.attachmentId)} (save_attachment exports it into the project)` : ''}${image.opaque === true ? ', opaque (no transparent background)' : ''}${prompt ? `, prompt used: ${prompt}` : ''}`
  })
  if (images.length > MAX_NOTED_IMAGES) lines.push(`(${images.length - MAX_NOTED_IMAGES} more not listed)`)
  const count = images.length === 1 ? 'one image' : `${images.length} images`
  return `[Recorded: this reply generated ${count} with the image tool, shown to the user in this order:\n${lines.join('\n')}]`
}
