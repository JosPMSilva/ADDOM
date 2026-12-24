// Text used only to estimate how many tokens a tool output or attached image costs.
//
// A screenshot is stored in the history as base64. Providers charge an image by its size in
// pixels (in the order of 1,500 tokens), not by the length of that text, which can be several
// hundred thousand characters. Counting the characters made a conversation with a few
// screenshots look many times larger than it is, and history was trimmed that still fitted.

const MEDIA_PART_TYPES = new Set(['media', 'image', 'image-data', 'file', 'file-data'])
const MEDIA_ESTIMATE_CHARS = 6_000
const MEDIA_ESTIMATE_FILLER = 'x'.repeat(MEDIA_ESTIMATE_CHARS)

// Opaque encrypted reasoning blobs and thought signatures are far longer than the input
// they cost. This share of their characters sizes a replayed item near the reasoning tokens
// that produced it: on a plan-route GPT-6 Luna thread (2026-11-25) one turn's replayed items,
// at a share of 0.36, were estimated at 150,755 tokens against 58,699 reasoning tokens reported.
const ENCRYPTED_REASONING_SHARE = 0.14
const scaleOpaque = text => text.slice(0, Math.ceil(text.length * ENCRYPTED_REASONING_SHARE))

function scaleReasoningDetails(list) {
  return list.map(entry => entry && typeof entry === 'object' && typeof entry.data === 'string'
    && String(entry.type || '').includes('encrypted') ? { ...entry, data: scaleOpaque(entry.data) } : entry)
}

// A kept Anthropic thinking block costs the full thinking it carries, which only its signature
// reflects: its text is empty (display omitted) or a summary that reads as far fewer tokens. On
// Haiku 5.5 a round's signature length was about 850 characters plus 3.6 per reasoning token
// reported (28 tokens: 952; 1,399 tokens: 5,900). With summarized text the same held (29,036
// tokens: 105,172 characters), while the summary text estimated at about a quarter of those tokens.
// The block counts those tokens, as text the estimator reads at 4 characters a token, in place of
// its text.
const ANTHROPIC_SIGNATURE_BASE_CHARS = 850
const ANTHROPIC_SIGNATURE_CHARS_PER_TOKEN = 3.6
function anthropicSignature(part) {
  const fromOptions = part.providerOptions?.anthropic?.signature
  if (typeof fromOptions === 'string' && fromOptions.length > 0) return fromOptions
  const fromMetadata = part.providerMetadata?.anthropic?.signature
  return typeof fromMetadata === 'string' ? fromMetadata : ''
}
const signedThinkingText = signature => 'x'.repeat(4 * Math.ceil(Math.max(0, signature.length - ANTHROPIC_SIGNATURE_BASE_CHARS)
  / ANTHROPIC_SIGNATURE_CHARS_PER_TOKEN))

function withEstimatedMediaSize(key, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  if (value.type === 'reasoning') {
    const signature = anthropicSignature(value)
    if (signature) {
      const sized = signedThinkingText(signature)
      if (sized.length > String(value.text || '').length) return { ...value, text: sized }
    }
  }
  if ((key === 'openai' || key === 'xai') && typeof value.reasoningEncryptedContent === 'string') {
    return { ...value, reasoningEncryptedContent: scaleOpaque(value.reasoningEncryptedContent) }
  }
  if (key === 'google' && typeof value.thoughtSignature === 'string') {
    return { ...value, thoughtSignature: scaleOpaque(value.thoughtSignature) }
  }
  if (key === 'anthropic' && (typeof value.signature === 'string' || typeof value.redactedData === 'string')) {
    return {
      ...value,
      // The signature was counted as the thinking it carries (above).
      ...(typeof value.signature === 'string' ? { signature: '' } : {}),
      ...(typeof value.redactedData === 'string' ? { redactedData: scaleOpaque(value.redactedData) } : {}),
    }
  }
  if (key === 'openaiCompatible' && Array.isArray(value.reasoning_details)) {
    return { ...value, reasoning_details: scaleReasoningDetails(value.reasoning_details) }
  }
  if (key === 'openrouter' && Array.isArray(value.reasoningDetails)) {
    return { ...value, reasoningDetails: scaleReasoningDetails(value.reasoningDetails) }
  }
  if (!MEDIA_PART_TYPES.has(String(value.type || '').toLowerCase())) return value
  const sized = { ...value }
  // Tool media carries its bytes in `data`, a user's image in `image`.
  for (const key of ['data', 'image']) {
    if (typeof value[key] === 'string' && value[key].length > MEDIA_ESTIMATE_CHARS) sized[key] = MEDIA_ESTIMATE_FILLER
  }
  return sized
}

export function stringifyToolOutputForEstimate(output) {
  return JSON.stringify(output, withEstimatedMediaSize)
}
