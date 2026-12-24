import { resolveRegistryModel } from '../../common/api-clients/model-registry.mjs'
import {
  isOpenRouterChatRouteBlocked,
  resolveOpenRouterChatEligibility,
} from '../../common/api-clients/openrouter-chat-eligibility.mjs'
import { readOpenRouterLiveModel } from '../../common/api-clients/openrouter-live-model-cache.mjs'

// Dispatch refuses only routes known to be wrong for chat; see
// OPENROUTER_BLOCKING_REASON_CODES.
export function assertOpenRouterChatEligible(providerId, modelId) {
  if (providerId !== 'openrouter') return
  const live = readOpenRouterLiveModel(modelId)
  const eligibility = resolveOpenRouterChatEligibility(live || resolveRegistryModel('openrouter', modelId)?.model || { id: modelId })
  if (!isOpenRouterChatRouteBlocked(eligibility)) return
  // The existing stream failure path carries this code; presentation belongs
  // to the picker/error view, and the stored selection and thread stay intact.
  const error = new Error(eligibility.reasonCode)
  error.code = 'openrouter_route_ineligible'
  error.reasonCode = eligibility.reasonCode
  throw error
}
