// Explicit non-assistant routes. Text output alone does not make a safety
// classifier suitable for ordinary chat or coding work.
const CLASSIFIER_ROUTES = new Set(['openai/gpt-oss-safeguard-20b', 'openai/gpt-oss-safeguard-120b'])

export function resolveOpenRouterChatEligibility(model = {}) {
  const id = String(model?.id || '').trim().toLowerCase().split(':')[0]
  let reasonCode = null
  const outputs = model?.openrouterLive
    ? model.openrouterLive.architecture?.outputModalities
    : model?.capabilities?.outputModalities
  if (CLASSIFIER_ROUTES.has(id)) reasonCode = 'openrouter_classifier_route'
  else if (!Array.isArray(outputs) || outputs.length === 0) reasonCode = 'openrouter_output_metadata_missing'
  else if (!outputs.includes('text')) reasonCode = 'openrouter_text_output_required'
  else if (outputs.some((kind) => kind !== 'text')) reasonCode = 'openrouter_media_output_unsupported'
  return { eligible: !reasonCode, reasonCode }
}

// Reasons that make a route wrong for chat. Missing output metadata is not
// one: it keeps a route out of new selection, but a stored custom id or a
// model newer than the cached list still runs and the provider decides.
export const OPENROUTER_BLOCKING_REASON_CODES = Object.freeze([
  'openrouter_classifier_route',
  'openrouter_text_output_required',
  'openrouter_media_output_unsupported',
])

export function isOpenRouterChatRouteBlocked(eligibility = null) {
  return eligibility?.eligible === false && OPENROUTER_BLOCKING_REASON_CODES.includes(eligibility.reasonCode)
}
