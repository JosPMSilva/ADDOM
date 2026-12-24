import { changedLinePlaces, diffTokens } from '../../../common/chat/diff-math.mjs'

// A run of unchanged words shorter than this, between two changes, reads as part of the change.
const MIN_KEPT_WORDS = 3
// Below this share of kept words a passage is rewritten: word marks would only scatter it.
const MIN_KEPT_SHARE = 0.3
const MAX_MARKED_PLACES = 200

/** The places where a revised plan differs from the text before it, by line of the new text. */
export function planRevisionPlaces(previousContent = '', content = '') {
  if (!previousContent || !content) return []
  return changedLinePlaces(previousContent.trimEnd(), content.trimEnd()).slice(0, MAX_MARKED_PLACES)
}

/** Markdown source as the words a reader sees, near enough to compare with the rendered text. */
export function plainPlanText(source = '') {
  return String(source || '').split('\n')
    .filter((line) => !/^\s*(\|?\s*:?-{3,}:?\s*)+\|?\s*$/.test(line) && !/^\s*(```|~~~)/.test(line))
    .map((line) => line
      .replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\|/g, ' '))
    .join(' ').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim()
}

const wordKey = (word) => word.replace(/[*`]/g, '')

/**
 * What changed between two passages, as character ranges of the new text that are new, and the old words
 * that went, each at the position in the new text where they stood.
 */
export function diffPlanWords(before = '', after = '') {
  const from = before.match(/\S+/g) || []
  const to = [...after.matchAll(/\S+/g)].map((match) => ({ word: wordKey(match[0]), start: match.index, end: match.index + match[0].length }))
  const whole = { added: to.length ? [[to[0].start, to.at(-1).end]] : [], removed: from.length ? [{ at: to[0]?.start ?? 0, text: from.join(' ') }] : [] }
  if (!from.length || !to.length) return whole
  const steps = diffTokens(from.map(wordKey), to.map((token) => token.word))
  if (!steps) return whole
  const kept = steps.reduce((total, step) => total + (step.same ? step.to[1] - step.to[0] : 0), 0)
  if (kept / Math.max(from.length, to.length) < MIN_KEPT_SHARE) return whole
  const merged = []
  steps.forEach((step, index) => {
    const between = index > 0 && index < steps.length - 1
    const same = step.same && !(between && step.to[1] - step.to[0] < MIN_KEPT_WORDS)
    const last = merged.at(-1)
    if (last && !last.same && !same) { last.from[1] = step.from[1]; last.to[1] = step.to[1] } else merged.push({ same, from: [...step.from], to: [...step.to] })
  })
  const changes = merged.filter((step) => !step.same)
  return {
    added: changes.filter((step) => step.to[1] > step.to[0]).map((step) => [to[step.to[0]].start, to[step.to[1] - 1].end]),
    removed: changes.filter((step) => step.from[1] > step.from[0]).map((step) => ({
      at: step.to[0] < to.length ? to[step.to[0]].start : after.length,
      text: from.slice(step.from[0], step.from[1]).join(' '),
    })),
  }
}

const element = (tagName, properties, value) => ({ type: 'element', tagName, properties, children: [{ type: 'text', value }] })
const removedElement = (text) => element('del', { dataPlanRemoved: 'true' }, text)
const TABLE_ROW = /^\s*\|/m
const BLOCK_TAGS = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'pre'])

// The text of the changed lines in reading order. Code is one piece, since its component takes plain text.
function collectPieces(node, [start, end], pieces, line = 0, table = null) {
  const children = node.children || []
  children.forEach((child) => {
    const childStart = child.position?.start?.line || line
    if (child.type === 'text') {
      let offset = 0
      const lines = child.value.split('\n')
      lines.forEach((value, index) => {
        if (value && childStart + index >= start && childStart + index <= end) pieces.push({ parent: node, node: child, offset, value, table, spaceAfter: index < lines.length - 1 })
        offset += value.length + 1
      })
      return
    }
    if (child.type !== 'element') return
    if (child.position && (child.position.start.line > end || child.position.end.line < start)) return
    if (child.tagName === 'pre') { child.properties = { ...child.properties, dataPlanChanged: 'true' }; return }
    if (child.tagName === 'code') {
      const value = (child.children || []).map((part) => part.value || '').join('')
      if (childStart >= start && value) pieces.push({ parent: node, node: child, value, table, whole: true })
      return
    }
    if (BLOCK_TAGS.has(child.tagName) && pieces.length) pieces.at(-1).spaceAfter = true
    collectPieces(child, [start, end], pieces, childStart, child.tagName === 'table' ? child : table)
  })
}

function collectEdits(pieces, before, showRemoved, edits, passages) {
  let text = ''
  for (const piece of pieces) {
    piece.start = text.length
    text += piece.value
    piece.end = text.length
    if (piece.spaceAfter) text += ' '
  }
  const { added, removed } = diffPlanWords(before, text)
  const editsOf = (piece) => {
    if (!edits.has(piece.node)) edits.set(piece.node, { parent: piece.parent, marks: [], gone: [], whole: piece.whole })
    return edits.get(piece.node)
  }
  for (const piece of pieces) {
    for (const [from, to] of added) {
      if (from >= piece.end || to <= piece.start) continue
      const offset = piece.offset || 0
      editsOf(piece).marks.push([offset + Math.max(from, piece.start) - piece.start, offset + Math.min(to, piece.end) - piece.start])
    }
  }
  if (showRemoved) {
    for (const { at, text: gone } of removed) {
      const piece = pieces.find((candidate) => at < candidate.end) || pieces.at(-1)
      if (piece.table && passages) { passages.push({ line: piece.table.position?.start.line, text: gone }); continue }
      editsOf(piece).gone.push([piece.whole ? 0 : (piece.offset || 0) + Math.max(0, Math.min(at, piece.end) - piece.start), gone])
    }
  }
}

// All at once, since two changed places can share one text node.
function applyEdits(edits) {
  for (const [node, { parent, marks, gone, whole }] of edits) {
    const next = []
    if (whole) {
      gone.forEach(([, value]) => next.push(removedElement(value), { type: 'text', value: ' ' }))
      next.push(marks.length ? { type: 'element', tagName: 'ins', properties: { dataPlanAdded: 'true' }, children: [node] } : node)
    } else {
      let position = 0
      const cuts = [...gone.map(([at, value]) => ({ at, value })), ...marks.map(([at, to]) => ({ at, to }))]
        .sort((a, b) => a.at - b.at || (a.value ? -1 : 1))
      for (const cut of cuts) {
        if (cut.at > position) { next.push({ type: 'text', value: node.value.slice(position, cut.at) }); position = cut.at }
        if (cut.value) {
          const atEnd = cut.at >= node.value.length
          if (atEnd) next.push({ type: 'text', value: ' ' })
          next.push(removedElement(cut.value))
          if (!atEnd) next.push({ type: 'text', value: ' ' })
        } else {
          next.push(element('ins', { dataPlanAdded: 'true' }, node.value.slice(cut.at, cut.to)))
          position = cut.to
        }
      }
      if (position < node.value.length) next.push({ type: 'text', value: node.value.slice(position) })
    }
    parent.children.splice(parent.children.indexOf(node), 1, ...next)
  }
}

// A passage with nothing in its place stands on its own where it was, as an item when that is inside a list.
function insertRemovedPassage(parent, line, text) {
  const list = parent.children.find((child) => ['ul', 'ol'].includes(child.tagName)
    && child.position?.start.line < line && child.position?.end.line >= line)
  if (list) { insertRemovedPassage(list, line, text); return }
  const index = parent.children.findIndex((child) => child.position?.start.line >= line)
  const block = { type: 'element', tagName: ['ul', 'ol'].includes(parent.tagName) ? 'li' : 'p', properties: {}, children: [removedElement(text)] }
  parent.children.splice(index < 0 ? parent.children.length : index, 0, block)
}

/** Marks a revised plan's new words in the rendered text and, when asked, the words that went. */
export default function rehypePlanRevisionMarks({ places = [], showRemoved = true } = {}) {
  return (tree) => {
    const collected = places.map((place) => {
      const pieces = []
      if (place.end >= place.start) collectPieces(tree, [place.start, place.end], pieces)
      return { place, pieces, before: plainPlanText(place.before) }
    })
    const edits = new Map()
    // Prose whose place a table took stands above that table: a cell is too narrow for it.
    const passages = []
    for (const { place, pieces, before } of collected) {
      if (pieces.length) collectEdits(pieces, before, showRemoved, edits, TABLE_ROW.test(place.before) ? null : passages)
      else if (place.end < place.start && showRemoved && before) insertRemovedPassage(tree, place.start, before)
    }
    applyEdits(edits)
    for (const { line, text } of passages) insertRemovedPassage(tree, line, text)
  }
}
