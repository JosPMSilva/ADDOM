import { listHiddenProviderIds } from '../../common/api-clients/model-catalog-visibility-settings.mjs'
import { getSettings } from '../settings.mjs'

// The paused providers hidden under the current settings. Agent routes and
// agent readiness share this so a paused provider never runs as an agent.
export function readHiddenProviderIds(hiddenProviderIds = null) {
  if (Array.isArray(hiddenProviderIds)) return hiddenProviderIds.map(id => String(id || '').trim().toLowerCase()).filter(Boolean)
  try {
    return listHiddenProviderIds(getSettings()?.modelCatalogVisibility)
  } catch {
    return listHiddenProviderIds()
  }
}
