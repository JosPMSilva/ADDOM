import { MAX_CANONICAL_PAYLOAD_JSON_CHARS } from '../../common/chat/composer-draft-limits.mjs'
import {
  DEFAULT_FETCH_TIMEOUT_MS,
  DEFAULT_MAX_RESPONSE_BODY_BYTES,
  DEFAULT_MAX_REDIRECT_HOPS,
  fetchTextWithSafeRedirects,
  isEquivalentRedirectOrigin,
} from '../utils/ssrf-guard.mjs'
import {
  createWebFetchRateLimiter,
  createWebFetchScheduler,
  normalizeWebFetchRequesterKey,
} from './web-fetch-rate-limit.mjs'
import { extractWebPageText } from './web-fetch-html-text.mjs'
import { createHash } from 'node:crypto'

const MAX_CONTENT_CHARS = 12_000
// The page is stored inside one recorded event, whose JSON has a size limit. Escaping can lengthen text,
// so the limit counts the text as JSON; the rest of the event fits in the space left.
export const MAX_ARCHIVED_PAGE_JSON_CHARS = MAX_CANONICAL_PAYLOAD_JSON_CHARS - 500_000

function archivablePageText(text) {
  let kept = text.slice(0, MAX_ARCHIVED_PAGE_JSON_CHARS)
  for (let size = JSON.stringify(kept).length; size > MAX_ARCHIVED_PAGE_JSON_CHARS; size = JSON.stringify(kept).length) {
    kept = kept.slice(0, Math.floor(kept.length * MAX_ARCHIVED_PAGE_JSON_CHARS / size) - 1)
  }
  return kept.length < text.length ? kept.replace(/[\uD800-\uDBFF]$/, '') : kept
}
// Identifies ADDOM to fetched sites with a contact URL that points at this project.
export const WEB_FETCH_USER_AGENT = 'ADDOM/1.0 (+https://github.com/JosPMSilva/ADDOM)'
const webFetchRateLimiter = createWebFetchRateLimiter({
  capacity: 12,
  refillPerSecond: 0.5,
  staleAfterMs: 120_000,
})
const acquireFetchCapacity = createWebFetchScheduler({ limiter: webFetchRateLimiter })
// Answers that come from the website itself. They are reported, not
// retried or routed around; the shared queue only handles ADDOM's own limit.
const SITE_REFUSAL_STATUSES = new Set([401, 403, 407, 451])

function fetchStatusError(status, statusText, url, headers) {
  const label = `HTTP ${status}${statusText ? ` ${statusText}` : ''}`
  if (SITE_REFUSAL_STATUSES.has(status)) {
    return Object.assign(new Error(`The website refused the request (${label}) at ${url}. This is the site, not ADDOM's fetch queue: do not retry it or route around it; report the page as blocked.`), {
      code: 'WEB_FETCH_SITE_BLOCKED', category: 'site_blocked', httpStatus: status,
    })
  }
  if (status === 429) {
    const retryAfter = String(headers?.get?.('retry-after') || '').trim().slice(0, 40)
    return Object.assign(new Error(`The website is rate limiting ADDOM (${label}) at ${url}${retryAfter ? `; it asked to wait ${retryAfter}` : ''}. Do not retry it in this turn; report the page as not checked.`), {
      code: 'WEB_FETCH_SITE_RATE_LIMITED', category: 'site_rate_limited', httpStatus: status,
    })
  }
  return Object.assign(new Error(`${label} fetching ${url}`), { code: 'WEB_FETCH_HTTP_ERROR', category: 'http_error', httpStatus: status })
}

// A failed connection arrives as a bare "fetch failed"; what went wrong is only in its cause.
function withConnectionCause(error, url) {
  const cause = error?.message === 'fetch failed' ? error.cause : null
  // The part after a semicolon is Node's advice to its own users.
  const detail = [String(cause?.message || '').split(';')[0], cause?.code].filter(Boolean).filter((part, index, all) => !index || !all[0].includes(part)).join(', ')
  if (!detail) return error
  return Object.assign(new Error(`Could not connect to ${url}: ${detail}`, { cause }), {
    code: 'WEB_FETCH_CONNECTION_FAILED', category: 'connection_failed',
  })
}

function queueWaitNote(admission) {
  const waitedMs = Number(admission?.waitedMs || 0)
  return waitedMs >= 1000 ? `Waited ${Math.round(waitedMs / 1000)} s in ADDOM's shared fetch queue before this request.` : ''
}

// The admission timing as data for the tool event, next to the text result.
function admissionTiming(admission) {
  return { queuedAhead: Number(admission?.queuedAhead || 0), waitedMs: Math.max(0, Number(admission?.waitedMs || 0)) }
}

function withTiming(error, timing) {
  if (error && typeof error === 'object' && Object.isExtensible(error) && error.waitedMs === undefined) Object.assign(error, timing)
  return error
}

/**
 * Fetch a web page and return clean readable text.
 * @param {string} _projectRoot - unused (web tool)
 * @param {{ url: string, reason: string }} toolInput
 * @returns {Promise<string>}
 */
export async function fetchPage(_projectRoot, toolInput, options = {}) {
  const requesterKey = normalizeWebFetchRequesterKey(options?.webFetchRequesterKey) || 'global'
  const rawUrl = String(toolInput?.url ?? '').trim()
  const reason = String(toolInput?.reason ?? '').trim()

  if (!rawUrl) throw new Error('url is required')
  const admission = await acquireFetchCapacity(requesterKey, { signal: options.signal })
  const timing = admissionTiming(admission)
  try {
    options.onFetchAdmission?.(timing)
  } catch {
    // Evidence collection must not change the fetch result.
  }
  try {
    return await fetchAdmitted(rawUrl, reason, queueWaitNote(admission), options)
  } catch (error) {
    throw withTiming(withConnectionCause(error, rawUrl), timing)
  }
}

// Media types read as text. HTML is reduced to its readable text; every other text format is returned as sent.
const TEXT_APPLICATION_TYPES = new Set(['application/json', 'application/xml', 'application/javascript',
  'application/ecmascript', 'application/x-ndjson', 'application/yaml', 'application/x-yaml', 'application/toml',
  'application/x-sh', 'application/sql', 'application/graphql'])

export function fetchedContentKind(contentType) {
  const mediaType = String(contentType || '').split(';')[0].trim().toLowerCase()
  if (mediaType === 'text/html' || mediaType === 'application/xhtml+xml') return 'html'
  if (mediaType.startsWith('text/')) return 'text'
  if (TEXT_APPLICATION_TYPES.has(mediaType) || /^application\/[\w.+-]+\+(json|xml|yaml)$/.test(mediaType)) return 'text'
  return null
}

async function fetchAdmitted(rawUrl, reason, waitNote, options) {
  options.signal?.throwIfAborted()

  const {
    status,
    statusText,
    headers,
    bodyText: rawBody,
    bodyTruncated,
    finalUrl,
    redirectCount,
    redirectTarget,
  } = await fetchTextWithSafeRedirects(rawUrl, {
    timeoutMs: DEFAULT_FETCH_TIMEOUT_MS,
    maxRedirectHops: DEFAULT_MAX_REDIRECT_HOPS,
    maxBodyBytes: DEFAULT_MAX_RESPONSE_BODY_BYTES,
    userAgent: WEB_FETCH_USER_AGENT,
    accept: 'text/html,text/plain;q=0.9,text/markdown;q=0.9,*/*;q=0.8',
    acceptLanguage: 'en-US,en;q=0.9',
    signal: options.signal,
    // The approval, or the turn's grant for a site, covers the address asked for. Only that site's own
    // apex <-> www or https redirects are followed; another site is named for its own fetch, which asks.
    allowRedirect: (start, next) => isEquivalentRedirectOrigin(start.origin, next.origin),
  })

  if (redirectTarget) {
    return [`URL: ${finalUrl}`, waitNote, `The page redirects to another site: ${redirectTarget}`,
      'This fetch follows only the same site\'s redirects. To read the page there, fetch that address; that fetch is checked on its own.']
      .filter(Boolean).join('\n')
  }

  if (status < 200 || status >= 300) throw fetchStatusError(status, statusText, finalUrl, headers)

  const contentType = String(headers.get('content-type') || '').toLowerCase()
  const contentKind = fetchedContentKind(contentType)
  if (!contentKind) {
    throw Object.assign(new Error(`Unsupported content type: ${contentType || 'none given'} (only HTML and text formats such as plain text, Markdown, JSON, XML or YAML are read)`), {
      code: 'WEB_FETCH_UNSUPPORTED_CONTENT', category: 'unsupported_content',
    })
  }

  // Status and media type, so the answer can say how a page responded, whatever its kind.
  const responseLine = `Response: HTTP ${status}${statusText ? ` ${statusText}` : ''}, ${contentType.split(';')[0].trim()}`
  let output
  if (contentKind === 'html') {
    const { title, metaDesc, bodyLines, links } = extractWebPageText(rawBody, finalUrl)
    const parts = []
    parts.push(`URL: ${finalUrl}`)
    parts.push(responseLine)
    if (waitNote) parts.push(waitNote)
    if (redirectCount > 0) parts.push(`Redirects followed: ${redirectCount}`)
    if (title) parts.push(`Title: ${title}`)
    if (metaDesc) parts.push(`Description: ${metaDesc}`)
    if (reason) parts.push(`Fetched reason: ${reason}`)
    parts.push('')
    if (bodyLines.length > 0) {
      parts.push(bodyLines.join('\n').replace(/\n{3,}/g, '\n\n').trim())
    } else {
      // An empty body otherwise reads as an empty page; most often the page is built by its scripts.
      parts.push('[The page has no readable text in its HTML. It may be built by scripts in the browser; browser_action, if available, can load it.]')
    }
    if (links.length > 0) {
      parts.push('')
      parts.push('Links:')
      for (const link of links.slice(0, 50)) {
        parts.push(`- ${link.href}${link.text ? ` - ${link.text}` : ''}`)
      }
    }
    output = parts.join('\n')
  } else {
    output = `URL: ${finalUrl}\n${responseLine}\n${waitNote ? `${waitNote}\n` : ''}${redirectCount > 0 ? `Redirects followed: ${redirectCount}\n` : ''}${reason ? `Fetched reason: ${reason}\n` : ''}\n${rawBody}`
  }

  const text = archivablePageText(output)
  const pageLength = output.length
  options.onExecutionFact?.({ version: 1, type: 'source_archive', payload: { kind: 'web_page',
    url: finalUrl, fetchedAt: Date.now(), untrusted: true, text, sizeBytes: Buffer.byteLength(text),
    contentHash: createHash('sha256').update(text).digest('hex'), responseBodyTruncated: bodyTruncated || text.length < pageLength } })
  if (output.length > MAX_CONTENT_CHARS) {
    // The extracted page is archived with this result (above), so the cut says how to read on.
    const kept = text.length < pageLength
      ? `Only the first ${text.length.toLocaleString('en-US')} characters are kept; to use all of it, download the address to a file. For the kept part, `
      : 'The whole page is kept: '
    output = output.slice(0, MAX_CONTENT_CHARS) + `\n\n[Content cut at ${MAX_CONTENT_CHARS.toLocaleString('en-US')} of ${pageLength.toLocaleString('en-US')} characters. ${kept}search_conversation with its URL gives its source_id, and read_source with offset ${MAX_CONTENT_CHARS} reads on.]`
  }
  if (bodyTruncated) {
    output += `\n\n[Response body truncated - exceeded ${DEFAULT_MAX_RESPONSE_BODY_BYTES} byte safety limit]`
  }

  return output
}
