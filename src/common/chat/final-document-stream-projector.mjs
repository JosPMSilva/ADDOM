import { markdownParseCache } from './markdown-parse-cache.mjs'
import { prepareMarkdownMathForBlockParse } from './markdown-math.mjs'

const MAX_SEEN_EVENT_IDS = 128

function normalizeSequence(value = 0) {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : 0
}

function rememberEventId(eventIds = [], eventId = '') {
  const normalized = String(eventId || '').trim()
  if (!normalized) return Array.isArray(eventIds) ? eventIds : []
  const next = [...(Array.isArray(eventIds) ? eventIds : []), normalized]
  return next.length > MAX_SEEN_EVENT_IDS ? next.slice(-MAX_SEEN_EVENT_IDS) : next
}

function stableTextHash(text = '') {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

function validTopLevelNodesFromTree(tree = null) {
  return (Array.isArray(tree?.children) ? tree.children : []).filter((node) => {
    const start = Number(node?.position?.start?.offset)
    const end = Number(node?.position?.end?.offset)
    return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start
  })
}

function nodesRequireDocumentContext(nodes = []) {
  const pending = Array.isArray(nodes) ? [...nodes] : []
  while (pending.length > 0) {
    const node = pending.pop()
    const type = String(node?.type || '')
    if (
      type === 'definition'
      || type === 'footnoteDefinition'
      || type === 'linkReference'
      || type === 'imageReference'
      || type === 'footnoteReference'
    ) {
      return true
    }
    if (Array.isArray(node?.children)) pending.push(...node.children)
  }
  return false
}

function trailingBoundaryIsStable(text = '', lastNode = null) {
  const end = Number(lastNode?.position?.end?.offset)
  if (!Number.isInteger(end) || end < 0) return false
  return /(?:\r?\n)[\t ]*(?:\r?\n)[\s]*$/.test(text.slice(end))
}

const OPEN_DISPLAY_MATH_LINE_RE = /^((?:[ \t]{0,3}>[ \t]?)*[ \t]*)\\\[[ \t]*$/
const CLOSE_DISPLAY_MATH_RE = /(?:^|[^\\])(?:\\\\)*\\\]/

function repairOpenFence(text = '') {
  const lines = String(text || '').split(/\r?\n/)
  let openFence = null
  let openDisplayMath = null
  for (const line of lines) {
    if (!openDisplayMath) {
      const match = line.match(/^[\t ]{0,3}(`{3,}|~{3,})(.*)$/)
      if (match) {
        const marker = match[1]
        if (!openFence) {
          openFence = { char: marker[0], length: marker.length }
          continue
        }
        if (
          marker[0] === openFence.char
          && marker.length >= openFence.length
          && String(match[2] || '').trim() === ''
        ) {
          openFence = null
        }
        continue
      }
    }
    if (!openFence) {
      if (!openDisplayMath) {
        const mathOpen = line.match(OPEN_DISPLAY_MATH_LINE_RE)
        if (mathOpen) {
          openDisplayMath = { prefix: mathOpen[1] }
        }
      } else if (CLOSE_DISPLAY_MATH_RE.test(line)) {
        openDisplayMath = null
      }
    }
  }
  if (openFence) {
    const closing = openFence.char.repeat(openFence.length)
    return `${text}${text.endsWith('\n') ? '' : '\n'}${closing}`
  }
  if (openDisplayMath) {
    return `${text}${text.endsWith('\n') ? '' : '\n'}${openDisplayMath.prefix}\\]`
  }
  return text
}

function createBlock({ id = '', messageId = '', start = 0, end = 0, text = '', renderText = text } = {}) {
  return Object.freeze({
    id: id || `${messageId || 'message'}:final-block:${start}:${end}:${stableTextHash(text)}`,
    start,
    end,
    text,
    renderText,
  })
}

function stablePrefixFromProjection(projection = null) {
  return (Array.isArray(projection?.blocks) ? projection.blocks : [])
    .map((block) => String(block?.text || ''))
    .join('')
}

export function advanceCanonicalFinalText(previous = null, input = {}) {
  const prior = previous && typeof previous === 'object'
    ? previous
    : { text: '', lastSequence: 0, seenEventIds: [], settled: false }
  const eventId = String(input?.eventId || '').trim()
  if (eventId && prior.seenEventIds?.includes(eventId)) return prior

  const sequence = normalizeSequence(input?.sequence)
  const final = input?.final === true
  if (!final && sequence > 0 && prior.lastSequence > 0 && sequence <= prior.lastSequence) return prior

  const incoming = String(input?.text ?? '')
  const operation = String(input?.operation || 'append').trim().toLowerCase()
  let text = prior.text || ''
  if (operation === 'replace') {
    text = incoming
  } else if (operation === 'cumulative') {
    if (incoming.startsWith(text)) text = incoming
    else if (!text.startsWith(incoming)) text = incoming
  } else if (operation === 'opaque' || operation === 'mixed') {
    if (incoming.startsWith(text)) text = incoming
    else if (!text.startsWith(incoming)) text += incoming
  } else {
    text += incoming
  }

  return {
    text,
    lastSequence: sequence || prior.lastSequence || 0,
    seenEventIds: rememberEventId(prior.seenEventIds, eventId),
    settled: final || prior.settled === true,
  }
}

export function projectStreamingFinalDocument({
  previous = null,
  messageId = '',
  text = '',
  settled = false,
} = {}) {
  const canonicalText = String(text ?? '')
  const normalizedMessageId = String(messageId || '').trim() || 'message'
  const previousMatchesMessage = previous?.messageId === normalizedMessageId
  let previousBlocks = previousMatchesMessage ? previous.blocks : []
  let previousStableText = previousMatchesMessage
    ? (typeof previous._stablePrefix === 'string' ? previous._stablePrefix : stablePrefixFromProjection(previous))
    : ''
  // Settling closes the last block even mid-sentence. Text can still arrive after that (a tool row can
  // show before the last words are drawn), so the last block is opened again and the text continues in it.
  const lastBlock = previousMatchesMessage && previous.settled === true && canonicalText !== previous.text
    ? previousBlocks.at(-1)
    : null
  if (lastBlock) {
    previousBlocks = previousBlocks.slice(0, -1)
    previousStableText = previousStableText.slice(0, lastBlock.start)
  }
  const canReuseStableBlocks = previousMatchesMessage && canonicalText.startsWith(previousStableText)
  const blocks = canReuseStableBlocks ? [...previousBlocks] : []
  const sourceStart = canReuseStableBlocks ? previousStableText.length : 0
  const source = canonicalText.slice(sourceStart)
  const parseSource = prepareMarkdownMathForBlockParse(source, { allowUnclosedDisplay: !settled })
  const sourceTree = markdownParseCache.parse(normalizedMessageId, parseSource, { retain: settled && parseSource === source })
  const nodes = validTopLevelNodesFromTree(sourceTree)
  // References and their definitions may sit in different blocks. The stable blocks never change once
  // cut, so whether they hold a reference construct is carried forward; only the new text is parsed.
  let stableRequiresDocumentContext = canReuseStableBlocks && previous.stableRequiresDocumentContext === true
  const requiresDocumentContext = stableRequiresDocumentContext
    || nodesRequireDocumentContext(Array.isArray(sourceTree?.children) ? sourceTree.children : [])

  let completeCount = settled ? nodes.length : Math.max(0, nodes.length - 1)
  if (
    !settled
    && nodes.length > 0
    && nodes.at(-1)?.type !== 'list'
    && trailingBoundaryIsStable(source, nodes.at(-1))
  ) {
    completeCount = nodes.length
  }

  let cursor = 0
  for (let index = 0; index < completeCount; index += 1) {
    const nextNodeStart = Number(nodes[index + 1]?.position?.start?.offset)
    const localEnd = Number.isInteger(nextNodeStart) ? nextNodeStart : source.length
    const blockText = source.slice(cursor, localEnd)
    blocks.push(createBlock({
      messageId: normalizedMessageId,
      start: sourceStart + cursor,
      end: sourceStart + localEnd,
      text: blockText,
    }))
    stableRequiresDocumentContext ||= nodesRequireDocumentContext([nodes[index]])
    cursor = localEnd
  }
  const stablePrefix = canonicalText.slice(0, sourceStart + cursor)

  const tailText = source.slice(cursor)
  // Build the whole-document block only when document-wide context is actually needed (or on lazy
  // property read), avoiding O(N) repairOpenFence + hashing over the full text on every 24 ms chunk.
  let cachedDocument = null
  const getDocument = () => {
    if (!cachedDocument) {
      cachedDocument = createBlock({
        id: `${normalizedMessageId}:final-document-context`,
        messageId: normalizedMessageId,
        start: 0,
        end: canonicalText.length,
        text: canonicalText,
        renderText: settled ? canonicalText : repairOpenFence(canonicalText),
      })
    }
    return cachedDocument
  }
  if (requiresDocumentContext) getDocument()
  const projection = {
    messageId: normalizedMessageId,
    text: canonicalText,
    settled: settled === true,
    requiresDocumentContext,
    stableRequiresDocumentContext,
    get document() {
      return getDocument()
    },
    blocks,
    tail: {
      id: `${normalizedMessageId}:final-tail:${sourceStart + cursor}`,
      start: sourceStart + cursor,
      text: tailText,
      renderText: settled ? tailText : repairOpenFence(tailText),
    },
  }
  Object.defineProperty(projection, '_stablePrefix', {
    value: stablePrefix,
    enumerable: false,
    configurable: false,
    writable: false,
  })
  return projection
}
