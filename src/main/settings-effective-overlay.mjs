import { listAdvancedConfigTargetPaths } from './advanced-config-schema.mjs'

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function mergeAdvancedOverlaySettings(base = {}, overlay = {}) {
  const out = {
    ...(isPlainObject(base) ? base : {}),
  }
  if (!isPlainObject(overlay)) return out
  for (const [key, value] of Object.entries(overlay)) {
    if (isPlainObject(value)) {
      out[key] = mergeAdvancedOverlaySettings(out[key], value)
    } else if (Array.isArray(value)) {
      out[key] = value.map((item) => (isPlainObject(item) ? mergeAdvancedOverlaySettings({}, item) : item))
    } else {
      out[key] = value
    }
  }
  return out
}

// OpenAI background responses are switched off, so settings.json cannot turn them on either.
const DISABLED_PATHS = ['providerRuntimeSettings.openai.enableBackgroundMode']

const ADVANCED_ONLY_PATHS = Object.freeze([...listAdvancedConfigTargetPaths(), ...DISABLED_PATHS].map((path) => path.split('.')))

function withoutPath(source, [head, ...rest]) {
  if (!isPlainObject(source) || !(head in source)) return source
  const out = { ...source }
  if (rest.length === 0) delete out[head]
  else out[head] = withoutPath(source[head], rest)
  return out
}

/**
 * Each setting has one home. Values that advanced.toml owns never come from or go to
 * settings.json, so a Settings save that carries the merged value cannot copy it there.
 */
export function withoutAdvancedOnlySettings(settings = {}) {
  return ADVANCED_ONLY_PATHS.reduce((current, path) => withoutPath(current, path), settings)
}
