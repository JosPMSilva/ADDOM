export function preparedNoticeCounts(result) {
  const pair = result.preparedCounts
  const owned = pair?.version === 1 && pair.operationId === result.checkpointId
  const linked = owned && pair.before?.envelopeHash && pair.after?.envelopeHash
  const before = linked ? pair.before : { tokens: result.estimatedBeforeTokens ?? result.tokens?.before, countSource: result.beforeCountSource }
  const after = linked ? pair.after : { tokens: result.estimatedAfterTokens ?? result.tokens?.input, countSource: result.afterCountSource }
  // An anchored count and an estimate both count the request as dispatched; a
  // provider's own count is compared only with one of the same kind.
  const provider = count => count.countSource === 'provider_count'
  const sameScale = provider(before) === provider(after) && (!provider(before)
    || before.exactness === after.exactness && before.method === after.method)
  const exact = Boolean(linked && sameScale && before.countSource === 'provider_count' && before.exactness === 'exact'
    && before.countedEnvelopeHash === before.envelopeHash && after.countedEnvelopeHash === after.envelopeHash)
  const fallback = (owned ? pair.estimates : null) || result.tokens
  return { before: !sameScale ? fallback?.before : before.tokens,
    after: !sameScale ? fallback?.input ?? fallback?.after : after.tokens, exact }
}
