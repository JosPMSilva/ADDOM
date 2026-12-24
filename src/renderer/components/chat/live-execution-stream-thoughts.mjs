import { normalizeReasoningPreview } from './live-execution-reasoning-render.mjs'

// A summary title is a paragraph that is only bold text ("**Reading file 2**"; parts sent without a
// break run together, "**A****B**"), as OpenAI reasoning summaries open each part. A bold phrase that
// starts a sentence is not a title. This reads the markdown shape of model output, never the user's words.
const TITLE_PARAGRAPH = /^(?:\*\*[^*\n]+\*\*)+$/

const rawTextByItem = new WeakMap()
const thoughtMetaCache = new WeakMap()
const mergedThoughtPairCache = new WeakMap()

export function setItemRawText(item, rawText) {
  if (item && typeof item === 'object') {
    rawTextByItem.set(item, String(rawText ?? ''))
  }
  return item
}

export function getItemRawText(item = {}) {
  if (item && typeof item === 'object') {
    if (Object.prototype.hasOwnProperty.call(item, 'rawLabel')) {
      return String(item.rawLabel ?? '')
    }
    const stored = rawTextByItem.get(item)
    if (stored !== undefined) return stored
  }
  return String(item?.label ?? '')
}

function thoughtText(item = {}) {
  return getItemRawText(item)
}

function getThoughtMeta(item = {}) {
  // Titles and heading-only checks must inspect the normalized display label that the UI renders,
  // not the pre-normalization raw text held in rawTextByItem for adjacent thought merging.
  const text = String(item?.label ?? '')
  if (item && typeof item === 'object') {
    const hit = thoughtMetaCache.get(item)
    if (hit && hit.text === text) return hit
  }
  const paragraphs = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean)
  const headingOnly = paragraphs.length > 0 && paragraphs.every((part) => TITLE_PARAGRAPH.test(part))
  const titles = paragraphs
    .filter((part) => TITLE_PARAGRAPH.test(part))
    .flatMap((part) => [...part.matchAll(/\*\*([^*\n]+)\*\*/g)].map((match) => match[1].trim()))
    .filter(Boolean)
  const meta = { text, headingOnly, titles }
  if (item && typeof item === 'object') thoughtMetaCache.set(item, meta)
  return meta
}

export function isHeadingOnlyThought(item = {}) {
  if (item?.kind !== 'reasoning') return false
  return getThoughtMeta(item).headingOnly
}

// The thought's titles in order. Its row shows the newest, so a live row names the current step and
// keeps that name once the thought settles.
export function thoughtTitles(item = {}) {
  if (item?.kind !== 'reasoning') return []
  return getThoughtMeta(item).titles
}

// The text under a thought's row. The row already names `title`, so a first paragraph that is only that
// title is left out; later part titles stay, as they mark where each part starts.
export function thoughtBodyText(text = '', title = '') {
  const source = String(text || '')
  const name = String(title || '').trim()
  if (!name) return source
  const match = source.match(/^\s*(\S[^\n]*?)\s*(?:\n\s*\n|$)/)
  if (!match || !TITLE_PARAGRAPH.test(match[1]) || match[1] !== `**${name}**`) return source
  return source.slice(match[0].length)
}

// What a thought's row opens on. A thought that is only titles opens on its parts, so earlier titles
// show; one that is a single title (or one title repeated) has nothing the row does not already say.
export function thoughtDetailText(item = {}, title = '') {
  const label = String(item?.label ?? '')
  const meta = getThoughtMeta(item)
  if (!meta.headingOnly) return thoughtBodyText(label, title)
  return new Set(meta.titles).size > 1 ? label : ''
}

function mergeTwoThoughts(previous, item) {
  const prevText = thoughtText(previous)
  const nextText = thoughtText(item)
  let bySecond = mergedThoughtPairCache.get(previous)
  if (bySecond) {
    const hit = bySecond.get(item)
    if (hit && hit.prevText === prevText && hit.nextText === nextText) return hit.merged
  }
  const rawMerged = `${prevText.trimEnd()}\n\n${nextText.trimStart()}`
  const merged = {
    ...previous,
    label: normalizeReasoningPreview(rawMerged),
  }
  delete merged.rawLabel
  setItemRawText(merged, rawMerged)
  if (!bySecond) {
    bySecond = new WeakMap()
    mergedThoughtPairCache.set(previous, bySecond)
  }
  bySecond.set(item, { prevText, nextText, merged })
  return merged
}

/**
 * Thoughts with no step between them are one thought, written in parts. Every thought keeps its
 * own row at its place in the stream, settled or not.
 */
export function mergeAdjacentThoughts(items = []) {
  const merged = []
  for (const item of Array.isArray(items) ? items : []) {
    const previous = merged.at(-1)
    if (item?.kind === 'reasoning' && previous?.kind === 'reasoning') {
      merged[merged.length - 1] = mergeTwoThoughts(previous, item)
      continue
    }
    merged.push(item)
  }
  return merged
}
