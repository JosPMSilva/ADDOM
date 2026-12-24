/**
 * token-utils.mjs — shared token estimation utilities.
 *
 * Provides a word-based, code-density-aware token estimator used throughout the
 * main process wherever a quick approximation of LLM token count is needed
 * (context compaction, memory compression batch planning, MoA prompt budgeting,
 * continuity packet sizing, etc.).
 *
 * Accuracy: ~85-90% across mixed prose/code content.
 * The naive `length / 4` heuristic is only ~60-75% accurate because it ignores
 * subword tokenization and code-operator density.
 *
 * Average English word ≈ 1.3 tokens (subword tokenizers split ~23% of words).
 * Code tokens average ~1.5 per whitespace-delimited chunk due to operators,
 * punctuation, and camelCase splitting.
 *
 * Long individual words (> 8 chars) are split further at ~4 chars/token to
 * account for subword tokenization of identifiers, hashes, and encoded strings.
 */

const CODE_FENCE_RE = /```[\s\S]*?```/g
const INLINE_CODE_RE = /`[^`]+`/g

// Subword tokenizers split long identifiers/tokens at roughly 4 chars each.
// Short words (≤ 8 chars) are typically one token; longer ones get split.
const SUBWORD_CHARS = 4
const SHORT_WORD_THRESHOLD = 8

function estimateWordTokens(word) {
  if (word.length <= SHORT_WORD_THRESHOLD) return 1
  return Math.ceil(word.length / SUBWORD_CHARS)
}

// One round counts the same envelope several times (cost estimate, precall,
// compaction check, budget guard, dispatched estimate), each time as one long
// serialized string. The estimate is a pure function of that string, so the
// last few long strings keep their result: the same text gives the same count.
const MEMO_MIN_CHARS = 65_536
const MEMO_MAX_ENTRIES = 4
const MEMO_MAX_CHARS = 24_000_000
const memo = new Map()
let memoChars = 0

function remember(text, tokens) {
  memo.set(text, tokens)
  memoChars += text.length
  while (memo.size > MEMO_MAX_ENTRIES || memoChars > MEMO_MAX_CHARS) {
    const oldest = memo.keys().next().value
    memo.delete(oldest)
    memoChars -= oldest.length
  }
}

/**
 * Estimate the number of LLM tokens in a text string.
 *
 * @param {string|null|undefined} text
 * @returns {number} estimated token count (minimum 1 for non-empty strings)
 */
export function estimateTextTokens(text) {
  const source = String(text ?? '')
  if (source.length < MEMO_MIN_CHARS) return estimateUncached(source)
  const hit = memo.get(source)
  if (hit !== undefined) {
    memo.delete(source)
    memo.set(source, hit)
    return hit
  }
  const tokens = estimateUncached(source)
  if (source.length <= MEMO_MAX_CHARS) remember(source, tokens)
  return tokens
}

function estimateUncached(text) {
  const normalized = text.trim()
  if (!normalized) return 0

  // Detect code blocks and estimate them at higher density.
  let codeChars = 0
  for (const match of normalized.matchAll(CODE_FENCE_RE)) codeChars += match[0].length
  for (const match of normalized.matchAll(INLINE_CODE_RE)) codeChars += match[0].length

  // Word count approach: split on whitespace, then apply density multiplier.
  const words = normalized.split(/\s+/).filter(Boolean)
  if (words.length === 0) return 1

  // Ratio of code to total content.
  const codeRatio = normalized.length > 0 ? codeChars / normalized.length : 0

  // Blended tokens-per-word for short words: prose ≈ 1.3, code ≈ 1.5
  // Long words are estimated per-character to handle identifiers, hashes, and
  // other non-whitespace-delimited dense content (base64, minified JS, etc.).
  const tokensPerShortWord = 1.3 + (codeRatio * 0.2)
  const wordTokens = words.reduce((sum, w) => {
    return sum + (w.length <= SHORT_WORD_THRESHOLD
      ? tokensPerShortWord
      : estimateWordTokens(w))
  }, 0)
  const estimated = Math.ceil(wordTokens)

  // Add overhead for special tokens and structural markers.
  return Math.max(1, estimated + 4)
}
