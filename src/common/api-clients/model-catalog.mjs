import { GENERATED_MODEL_CATALOG_MERGED } from './generated/model-catalog.merged.mjs'
import { GENERATED_MODEL_CATALOG_LOOKUP } from './generated/model-catalog.lookup.mjs'
import { GENERATED_MODEL_CATALOG_PROVIDER_LOGOS } from './generated/model-catalog.provider-logos.mjs'
import {
  cloneJson,
  getMergedCatalogProvider,
  normalizeProviderId,
  trimString,
} from './model-catalog-ids.mjs'

// Merged when the catalog is generated; the app only reads it.
const MERGED_MODEL_CATALOG = Object.freeze(GENERATED_MODEL_CATALOG_MERGED)

export function listModelCatalogProviders() {
  return cloneJson(MERGED_MODEL_CATALOG.providers)
}

export function getModelCatalogProvider(providerId = '') {
  return getMergedCatalogProvider(MERGED_MODEL_CATALOG, providerId)
}

export function getMergedModelCatalogSnapshot() {
  return cloneJson(MERGED_MODEL_CATALOG.providers)
}

export function getGeneratedModelCatalogProviderLookup(providerId = '') {
  const normalized = normalizeProviderId(providerId)
  const entry = GENERATED_MODEL_CATALOG_LOOKUP?.providersById?.[normalized]
  return entry ? cloneJson(entry) : null
}

export function getGeneratedModelCatalogModelLookup(providerId = '', modelId = '') {
  const normalizedProviderId = normalizeProviderId(providerId)
  const normalizedModelId = trimString(modelId)
  if (!normalizedProviderId || !normalizedModelId) return null
  const entry = GENERATED_MODEL_CATALOG_LOOKUP?.modelsByProviderId?.[normalizedProviderId]?.[normalizedModelId]
  return entry ? cloneJson(entry) : null
}

export function getModelCatalogProviderLogo(providerId = '') {
  const normalized = normalizeProviderId(providerId)
  const entry = GENERATED_MODEL_CATALOG_PROVIDER_LOGOS?.[normalized]
  return entry ? cloneJson(entry) : null
}
