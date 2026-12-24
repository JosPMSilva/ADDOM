// Small pure helpers for the language picker and the image preview.

export const AUTO_LANGUAGE_ID = ''

/** Languages whose name, id or extension matches the query; names that start with it come first. */
export function filterEditorLanguages(languages = [], query = '') {
  const needle = String(query || '').trim().toLowerCase()
  if (!needle) return languages
  const extensionNeedle = needle.startsWith('.') ? needle : `.${needle}`
  const scored = []
  for (const language of languages) {
    const name = String(language.name || '').toLowerCase()
    const id = String(language.id || '').toLowerCase()
    const extensions = (language.extensions || []).map((extension) => String(extension).toLowerCase())
    let score = -1
    if (name.startsWith(needle) || id.startsWith(needle)) score = 0
    else if (extensions.includes(extensionNeedle)) score = 1
    else if (name.includes(needle) || id.includes(needle)) score = 2
    if (score >= 0) scored.push({ language, score })
  }
  return scored.sort((a, b) => a.score - b.score).map((entry) => entry.language)
}

// The short name the preview bars show: PDF, PNG, SVG.
export function previewFormatLabel(mediaType = '') {
  const subtype = String(mediaType || '').split('/').pop().replace(/^(x-|vnd\.microsoft\.)/, '').replace(/\+xml$/, '')
  return subtype === 'icon' ? 'ICO' : subtype.toUpperCase()
}

export function formatPreviewFileSize(bytes = 0) {
  const size = Math.max(0, Number(bytes) || 0)
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}
