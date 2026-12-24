import coreEn from './locales/en/core.json' with { type: 'json' }
import settingsEn from './locales/en/settings.json' with { type: 'json' }

export const DEFAULT_RENDERER_I18N_NAMESPACE = 'core'

export const RENDERER_I18N_NAMESPACES = Object.freeze([
  DEFAULT_RENDERER_I18N_NAMESPACE,
  'settings',
])

// The namespace objects stay writable: in dev an edited locale file is swapped into them in place.
export const EN_RENDERER_I18N_RESOURCES = Object.freeze({
  core: coreEn,
  settings: settingsEn,
})

// English ships in the entry chunk: it is the fallback every lookup ends on. Every other locale is a
// chunk pair loaded when it becomes the UI language, so a boot reads one locale (about 0.3 MB), not
// all sixteen (4.4 MB). Both namespaces load together: the settings strings also label the chat
// header, the command palette and the app shell. The pseudo-locale is for validation and stays out
// of production builds.
const RENDERER_LOCALE_LOADERS = Object.freeze({
  'es': () => Promise.all([import('./locales/es/core.json', { with: { type: 'json' } }), import('./locales/es/settings.json', { with: { type: 'json' } })]),
  'pt-BR': () => Promise.all([import('./locales/pt-BR/core.json', { with: { type: 'json' } }), import('./locales/pt-BR/settings.json', { with: { type: 'json' } })]),
  'fr': () => Promise.all([import('./locales/fr/core.json', { with: { type: 'json' } }), import('./locales/fr/settings.json', { with: { type: 'json' } })]),
  'de': () => Promise.all([import('./locales/de/core.json', { with: { type: 'json' } }), import('./locales/de/settings.json', { with: { type: 'json' } })]),
  'ja': () => Promise.all([import('./locales/ja/core.json', { with: { type: 'json' } }), import('./locales/ja/settings.json', { with: { type: 'json' } })]),
  'zh-CN': () => Promise.all([import('./locales/zh-CN/core.json', { with: { type: 'json' } }), import('./locales/zh-CN/settings.json', { with: { type: 'json' } })]),
  'ko': () => Promise.all([import('./locales/ko/core.json', { with: { type: 'json' } }), import('./locales/ko/settings.json', { with: { type: 'json' } })]),
  'it': () => Promise.all([import('./locales/it/core.json', { with: { type: 'json' } }), import('./locales/it/settings.json', { with: { type: 'json' } })]),
  'nl': () => Promise.all([import('./locales/nl/core.json', { with: { type: 'json' } }), import('./locales/nl/settings.json', { with: { type: 'json' } })]),
  'pl': () => Promise.all([import('./locales/pl/core.json', { with: { type: 'json' } }), import('./locales/pl/settings.json', { with: { type: 'json' } })]),
  'tr': () => Promise.all([import('./locales/tr/core.json', { with: { type: 'json' } }), import('./locales/tr/settings.json', { with: { type: 'json' } })]),
  'uk': () => Promise.all([import('./locales/uk/core.json', { with: { type: 'json' } }), import('./locales/uk/settings.json', { with: { type: 'json' } })]),
  'id': () => Promise.all([import('./locales/id/core.json', { with: { type: 'json' } }), import('./locales/id/settings.json', { with: { type: 'json' } })]),
  'vi': () => Promise.all([import('./locales/vi/core.json', { with: { type: 'json' } }), import('./locales/vi/settings.json', { with: { type: 'json' } })]),
  ...(import.meta.env?.PROD ? {} : {
    'en-XA': () => Promise.all([import('./locales/en-XA/core.json', { with: { type: 'json' } }), import('./locales/en-XA/settings.json', { with: { type: 'json' } })]),
  }),
})

export const RENDERER_I18N_LOCALES = Object.freeze(['en', ...Object.keys(RENDERER_LOCALE_LOADERS)])

// The locales loaded so far, by code: English from the start, the others as loadRendererLocaleResources
// brings them in. A lookup in a locale not loaded yet falls through to English.
export const RENDERER_I18N_RESOURCES = { en: EN_RENDERER_I18N_RESOURCES }
const pendingLocaleLoads = new Map()

export function loadRendererLocaleResources(locale = 'en') {
  const code = String(locale || '').trim()
  if (RENDERER_I18N_RESOURCES[code]) return Promise.resolve(RENDERER_I18N_RESOURCES[code])
  const load = RENDERER_LOCALE_LOADERS[code]
  if (!load) return Promise.resolve(null)
  if (!pendingLocaleLoads.has(code)) {
    pendingLocaleLoads.set(code, load().then(([core, settings]) => {
      RENDERER_I18N_RESOURCES[code] = Object.freeze({ core: core.default, settings: settings.default })
      return RENDERER_I18N_RESOURCES[code]
    }).finally(() => pendingLocaleLoads.delete(code)))
  }
  return pendingLocaleLoads.get(code)
}

const RENDERER_CANONICAL_ENGLISH_TERMS = Object.freeze({
  addom_moa: 'ADDOM MoA',
  ai_generated_agent_role: 'AI-Generated Agent Role',
  artifacts: 'Artifacts',
  ask: 'Ask',
  auto: 'Auto',
  auto_compact_limit: 'Auto-compact limit',
  auto_compact_trigger: 'Auto-compact trigger',
  autonomy: 'Autonomy',
  backend: 'Backend',
  background_jobs: 'Background Jobs',
  command_palette: 'Command Palette',
  compact: '/compact',
  compact_prompt: 'Compact prompt',
  continue_planning: 'Continue Planning',
  cwd: 'cwd',
  delete_file: 'delete_file',
  delegate_to_agents: 'delegate_to_agents',
  delegate_wildcard: 'delegate_*',
  docker: 'Docker',
  edit_file: 'edit_file',
  execute: 'Execute',
  frontend: 'Frontend',
  full_access: 'Full access',
  info: 'Info',
  implement_plan: 'Implement Plan',
  job_id: 'job_id',
  manual: 'Manual',
  moa: 'MoA',
  permission: 'Permission',
  permission_mode: 'Permission mode',
  plan: 'Plan',
  question_user: 'question_user',
  quick_actions: 'Quick Actions',
  rate_limits: 'Rate Limits',
  reasoning_effort: 'Reasoning effort',
  role: 'Role',
  role_name: 'Role Name',
  response_id: 'response_id',
  runbook: 'Runbook',
  sandbox: 'Sandbox',
  save_role: 'Save Role',
  save_role_continue: 'Save Role & Continue',
  slash_agent: '/agent',
  slash_agents: '/agents',
  thread: 'Thread',
  thread_history: 'Thread History',
  thread_only: 'Thread Only',
  thread_project: 'Thread + Project',
  thinking: 'Thinking',
  transport_mode: 'transportMode',
  use_for_delegation: 'Use for this delegation',
  workspace: 'Workspace',
  wsl: 'WSL',
  write_file: 'write_file',
})

function applyCanonicalEnglishMarkers(template) {
  if (typeof template !== 'string' || !template.includes('[[canon:')) return template
  return template.replace(/\[\[canon:([a-z0-9_]+)\]\]/gi, (_match, rawKey) => {
    const key = String(rawKey || '').trim().toLowerCase()
    return RENDERER_CANONICAL_ENGLISH_TERMS[key] || ''
  })
}

function readNestedValue(source, keyPath = '') {
  const segments = String(keyPath || '')
    .split('.')
    .map((segment) => String(segment || '').trim())
    .filter(Boolean)
  if (!segments.length) return undefined

  let current = source
  for (const segment of segments) {
    if (!current || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, segment)) {
      return undefined
    }
    current = current[segment]
  }
  return current
}

function readBalancedBlock(text, openIndex) {
  let depth = 0
  for (let index = openIndex; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1
    else if (text[index] === '}') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

function selectPluralBranch(body, count, locale) {
  const branches = new Map()
  let cursor = 0
  while (cursor < body.length) {
    const open = body.indexOf('{', cursor)
    if (open < 0) break
    const close = readBalancedBlock(body, open)
    if (close < 0) break
    branches.set(body.slice(cursor, open).trim(), body.slice(open + 1, close))
    cursor = close + 1
  }
  let category = 'other'
  try {
    category = new Intl.PluralRules(locale || 'en').select(count)
  } catch {
    category = count === 1 ? 'one' : 'other'
  }
  return branches.get(`=${count}`) ?? branches.get(category) ?? branches.get('other') ?? ''
}

// The full ICU formatter only runs once i18next is ready; this keeps plural
// strings readable before that instead of showing the raw pattern.
export function formatPluralPatterns(template, values = {}, locale = 'en') {
  if (typeof template !== 'string' || !template.includes(', plural,')) return template
  let output = ''
  let cursor = 0
  const opener = /\{\s*([A-Za-z0-9_]+)\s*,\s*plural\s*,/g
  let match = opener.exec(template)
  while (match) {
    const close = readBalancedBlock(template, match.index)
    if (close < 0) break
    const count = Number(values?.[match[1]])
    const safeCount = Number.isFinite(count) ? count : 0
    const branch = selectPluralBranch(template.slice(opener.lastIndex, close), safeCount, locale)
    output += template.slice(cursor, match.index) + branch.replace(/#/g, String(safeCount))
    cursor = close + 1
    opener.lastIndex = cursor
    match = opener.exec(template)
  }
  return output + template.slice(cursor)
}

export function interpolateText(template, values = {}, locale = 'en') {
  if (typeof template !== 'string') return template
  const interpolated = formatPluralPatterns(template, values, locale).replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, rawKey) => {
    const key = String(rawKey || '').trim()
    const value = values?.[key]
    if (value === null || value === undefined) return ''
    return String(value)
  })
  return applyCanonicalEnglishMarkers(interpolated)
}

function resolveRendererResourceCandidates(locale = 'en') {
  const normalizedLocale = String(locale || '').trim()
  const candidates = []

  if (normalizedLocale) {
    candidates.push(normalizedLocale)
    const baseLocale = normalizedLocale.split('-')[0]
    if (baseLocale && baseLocale !== normalizedLocale) {
      candidates.push(baseLocale)
    }
  }

  candidates.push('en')

  return Array.from(new Set(candidates)).filter((candidate) => (
    candidate && Object.prototype.hasOwnProperty.call(RENDERER_I18N_RESOURCES, candidate)
  ))
}

function resolveNamespacedKey(rawKey = '', fallbackNamespaces = []) {
  const key = String(rawKey || '').trim()
  if (!key) return { namespaces: [...fallbackNamespaces], path: '' }

  const separatorIndex = key.indexOf(':')
  if (separatorIndex <= 0) {
    return { namespaces: [...fallbackNamespaces], path: key }
  }

  const namespace = key.slice(0, separatorIndex).trim()
  const path = key.slice(separatorIndex + 1).trim()
  if (!namespace || !path) {
    return { namespaces: [...fallbackNamespaces], path: key }
  }

  return { namespaces: [namespace], path }
}

export function createRendererTranslator({
  locale = 'en',
  namespaces = RENDERER_I18N_NAMESPACES,
} = {}) {
  const normalizedNamespaces = Array.isArray(namespaces) && namespaces.length > 0
    ? namespaces.map((namespace) => String(namespace || '').trim()).filter(Boolean)
    : [...RENDERER_I18N_NAMESPACES]
  const resourceCandidates = resolveRendererResourceCandidates(locale)

  return function translateRendererText(key, options = {}) {
    const { defaultValue } = options || {}
    const interpolationValues = options && typeof options === 'object'
      ? Object.fromEntries(
        Object.entries(options).filter(([entryKey]) => entryKey !== 'defaultValue'),
      )
      : {}
    const { namespaces: keyNamespaces, path } = resolveNamespacedKey(key, normalizedNamespaces)

    for (const resourceLocale of resourceCandidates) {
      const localeResources = RENDERER_I18N_RESOURCES[resourceLocale]
      for (const namespace of keyNamespaces) {
        const namespaceResources = localeResources?.[namespace]
        const resolvedValue = readNestedValue(namespaceResources, path)
        if (typeof resolvedValue === 'string') {
          return interpolateText(resolvedValue, interpolationValues, resourceLocale)
        }
      }
    }

    if (typeof defaultValue === 'string') {
      return interpolateText(defaultValue, interpolationValues, locale)
    }

    return String(key || '')
  }
}


// Dev only: a locale edit swaps its strings in place and tells i18next, instead of every importer
// reloading the whole app (a batch of locale writes reloaded it several times in a row). Vite reads
// the accepted files from the literal list, which follows the order of the slots below.
export const RENDERER_LOCALE_UPDATED_EVENT = 'addom:renderer-locale-updated'
if (import.meta.hot) {
  const slots = ['en', 'es', 'pt-BR', 'fr', 'de', 'ja', 'zh-CN', 'ko', 'it', 'nl', 'pl', 'tr', 'uk', 'id', 'vi', 'en-XA']
    .flatMap((locale) => RENDERER_I18N_NAMESPACES.map((namespace) => [locale, namespace]))
  import.meta.hot.accept([
    './locales/en/core.json',
    './locales/en/settings.json',
    './locales/es/core.json',
    './locales/es/settings.json',
    './locales/pt-BR/core.json',
    './locales/pt-BR/settings.json',
    './locales/fr/core.json',
    './locales/fr/settings.json',
    './locales/de/core.json',
    './locales/de/settings.json',
    './locales/ja/core.json',
    './locales/ja/settings.json',
    './locales/zh-CN/core.json',
    './locales/zh-CN/settings.json',
    './locales/ko/core.json',
    './locales/ko/settings.json',
    './locales/it/core.json',
    './locales/it/settings.json',
    './locales/nl/core.json',
    './locales/nl/settings.json',
    './locales/pl/core.json',
    './locales/pl/settings.json',
    './locales/tr/core.json',
    './locales/tr/settings.json',
    './locales/uk/core.json',
    './locales/uk/settings.json',
    './locales/id/core.json',
    './locales/id/settings.json',
    './locales/vi/core.json',
    './locales/vi/settings.json',
    './locales/en-XA/core.json',
    './locales/en-XA/settings.json',
  ], (modules) => {
    const updated = []
    modules.forEach((module, index) => {
      const next = module?.default
      const [locale, namespace] = slots[index] || []
      const current = RENDERER_I18N_RESOURCES[locale]?.[namespace]
      if (!next || !current) return
      for (const key of Object.keys(current)) delete current[key]
      Object.assign(current, next)
      updated.push({ locale, namespace })
    })
    // One event for the batch: a write to every locale re-renders the open views once.
    if (updated.length > 0) globalThis.dispatchEvent?.(new CustomEvent(RENDERER_LOCALE_UPDATED_EVENT, { detail: { updated } }))
  })
}
