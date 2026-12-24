const BROWSER_SEARCH_ENGINES = Object.freeze({
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  bing: 'https://www.bing.com/search?q=',
})

export const BROWSER_SEARCH_ENGINE_OPTIONS = Object.freeze(Object.keys(BROWSER_SEARCH_ENGINES))

// 'always': each thread's browser keeps its cookies and site data on disk. 'session': they last while the chat's browser is open.
export const BROWSER_KEEP_COOKIES_OPTIONS = Object.freeze(['always', 'session'])

export const BROWSER_BLOCKED_SITES_MAX = 200

export const DEFAULT_BROWSER_SETTINGS = Object.freeze({
  searchEngine: 'google',
  keepCookies: 'always',
  blockedSites: Object.freeze([]),
})

/** A blocked-site entry is a host name: "example.com" also covers its subdomains. */
export function normalizeBlockedSite(value = '') {
  let text = String(value || '').trim().toLowerCase()
  if (!text) return ''
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(text)) text = `http://${text}`
  try {
    const host = new URL(text).hostname.replace(/^www\./, '').replace(/\.$/, '')
    return /^[a-z0-9.-]+$/.test(host) && host.includes('.') ? host : (host === 'localhost' ? host : '')
  } catch {
    return ''
  }
}

export function normalizeBrowserSettings(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const searchEngine = String(source.searchEngine || '').trim().toLowerCase()
  const keepCookies = String(source.keepCookies || '').trim().toLowerCase()
  const sites = Array.isArray(source.blockedSites) ? source.blockedSites : []
  return {
    searchEngine: BROWSER_SEARCH_ENGINE_OPTIONS.includes(searchEngine) ? searchEngine : DEFAULT_BROWSER_SETTINGS.searchEngine,
    keepCookies: BROWSER_KEEP_COOKIES_OPTIONS.includes(keepCookies) ? keepCookies : DEFAULT_BROWSER_SETTINGS.keepCookies,
    blockedSites: [...new Set(sites.map(normalizeBlockedSite).filter(Boolean))].slice(0, BROWSER_BLOCKED_SITES_MAX),
  }
}

/** True when the address's host is a blocked site or one of its subdomains. */
export function isBlockedSite(address = '', blockedSites = []) {
  if (!Array.isArray(blockedSites) || blockedSites.length === 0) return false
  let host = ''
  try {
    host = new URL(String(address || '')).hostname.toLowerCase().replace(/\.$/, '')
  } catch {
    return false
  }
  if (!host) return false
  return blockedSites.some((site) => host === site || host.endsWith(`.${site}`))
}

/**
 * What the user typed in the address bar is a search when it has spaces, or is one word that is
 * not an address: no scheme, no dot, no port and not localhost.
 */
export function isBrowserSearchText(text = '') {
  const value = String(text || '').trim()
  if (!value) return false
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^(about|data|file):/i.test(value)) return false
  if (/\s/.test(value)) return true
  const host = value.split(/[/?#]/)[0]
  if (/^localhost(:\d+)?$/i.test(host)) return false
  if (host.includes('.') || /:\d+$/.test(host) || host.startsWith('[')) return false
  return true
}

export function browserSearchUrl(text = '', engine = DEFAULT_BROWSER_SETTINGS.searchEngine) {
  const base = BROWSER_SEARCH_ENGINES[engine] || BROWSER_SEARCH_ENGINES[DEFAULT_BROWSER_SETTINGS.searchEngine]
  return `${base}${encodeURIComponent(String(text || '').trim())}`
}
