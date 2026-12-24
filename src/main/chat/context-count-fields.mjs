// Payload fields for the provider's count of a compaction's before and after
// envelopes. A counted phase keeps the layered count it replaced, so the record
// holds both; a phase the provider could not count records why.
export function providerCountRecord(count = null) {
  if (!count?.providerCount) return null
  return { ...count.providerCount, tokens: count.tokens,
    ...(Number(count.layeredTokens) > 0 ? { layeredTokens: count.layeredTokens } : {}),
    ...(count.layeredCountSource ? { layeredCountSource: count.layeredCountSource } : {}) }
}

export function providerCountFields({ before = null, after = null } = {}) {
  const counted = {}, unavailable = {}
  for (const [phase, count] of [['before', before], ['after', after]]) {
    const record = providerCountRecord(count)
    if (record) counted[phase] = record
    else if (count?.providerCountUnavailable) unavailable[phase] = String(count.providerCountUnavailable)
  }
  return { ...(Object.keys(counted).length ? { providerCount: counted } : {}),
    ...(Object.keys(unavailable).length ? { providerCountUnavailable: unavailable } : {}) }
}

export function preparedCountPair({ operationId, before, after, beforeEnvelopeHash, afterEnvelopeHash, estimates, route }) {
  const phase = (count, envelopeHash) => ({ tokens: count.tokens, countSource: count.countSource,
    exactness: count.providerCount?.exactness || 'estimated', ...(count.providerCount?.method ? { method: count.providerCount.method } : {}),
    ...(count.providerCount?.envelopeHash ? { countedEnvelopeHash: count.providerCount.envelopeHash } : {}),
    envelopeHash: envelopeHash || null })
  return { version: 1, operationId, route, before: phase(before, beforeEnvelopeHash), after: phase(after, afterEnvelopeHash), estimates }
}
