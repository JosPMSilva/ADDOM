import {
  CAPABILITY_CATALOG_BASE_URI,
  CAPABILITY_CATALOG_INDEX_PATH,
  buildCapabilityCatalogPages,
  assertCapabilityCatalogPageCaps,
} from './capability-catalog-builder.mjs'
import { buildBuiltInCapabilityCatalog } from './capability-catalog-builtins.mjs'
import { buildMcpCapabilityEntries } from './capability-catalog-mcp.mjs'
import { buildSkillCapabilityEntries } from './capability-catalog-skills.mjs'
import { BUILTIN_SKILLS_BASE_URI, buildBuiltinSkillPages, builtinSkillPath } from './builtin-skills.mjs'
import { buildSafeSearchRegex } from './file-tools-search-utils.mjs'
import { clampInt, isCapabilityCatalogVirtualPath } from './file-tools-path-utils.mjs'

const DEFAULT_SEARCH_LIMIT = 50
const MAX_SEARCH_LIMIT = 200

function isSkillsUri(path = '') {
  return path === BUILTIN_SKILLS_BASE_URI || path.startsWith(`${BUILTIN_SKILLS_BASE_URI}/`)
}

// addom://skills, addom://skills/<name> and addom://skills/<name>/SKILL.md, in any case.
function normalizeSkillSuffix(suffix, raw) {
  if (!suffix) return BUILTIN_SKILLS_BASE_URI
  const match = /^([a-z0-9][a-z0-9-]*)(?:\/skill\.md)?$/.exec(suffix)
  if (!match) throw new Error(`Invalid skill path: ${raw}`)
  return builtinSkillPath(match[1])
}

function normalizeCatalogUri(input = '') {
  const raw = String(input ?? '').trim().replace(/\\/g, '/')
  const lower = raw.toLowerCase()
  if (!isCapabilityCatalogVirtualPath(raw)) return ''
  if (/[?#]/.test(raw)) {
    throw new Error(`Invalid capability catalog path: ${raw}`)
  }
  // The single-slash form (addom:/capabilities) is accepted too.
  const root = lower.replace(/^addom:\/(?!\/)/, 'addom://').startsWith(BUILTIN_SKILLS_BASE_URI)
    ? BUILTIN_SKILLS_BASE_URI
    : CAPABILITY_CATALOG_BASE_URI
  const prefixLength = lower.startsWith('addom://') ? root.length : root.length - 1
  const suffix = lower.slice(prefixLength).replace(/^\/+|\/+$/g, '')
  if (root === BUILTIN_SKILLS_BASE_URI) return normalizeSkillSuffix(suffix, raw)
  if (!suffix) return CAPABILITY_CATALOG_INDEX_PATH
  if (suffix.includes('/') || suffix === '.' || suffix === '..' || suffix.includes('..')) {
    throw new Error(`Invalid capability catalog path: ${raw}`)
  }
  if (!/^[a-z0-9][a-z0-9-]*\.md$/.test(suffix)) {
    throw new Error(`Invalid capability catalog page path: ${raw}`)
  }
  return `${CAPABILITY_CATALOG_BASE_URI}/${suffix}`
}

function getCatalogPages({ projectRoot = '' } = {}) {
  const entries = [
    ...buildBuiltInCapabilityCatalog().entries,
    ...buildMcpCapabilityEntries(),
    ...buildSkillCapabilityEntries({ projectFolder: projectRoot }),
  ]
  const pages = buildCapabilityCatalogPages(entries)
  assertCapabilityCatalogPageCaps(pages)
  return pages
}

function getPagesFor(catalogPath, { projectRoot = '' } = {}) {
  return isSkillsUri(catalogPath) ? buildBuiltinSkillPages() : getCatalogPages({ projectRoot })
}

function listCatalogPaths(pages) {
  return [...pages.keys()].sort()
}

export { isCapabilityCatalogVirtualPath }

export function normalizeCapabilityCatalogVirtualPath(filePath = '') {
  return normalizeCatalogUri(filePath)
}

export async function readCapabilityCatalogVirtualFile({ path: filePath, projectRoot = '' } = {}) {
  const catalogPath = normalizeCatalogUri(filePath)
  const pages = getPagesFor(catalogPath, { projectRoot })
  const page = pages.get(catalogPath)
  if (page === undefined) {
    const label = isSkillsUri(catalogPath) ? 'Skill' : 'Capability catalog page'
    // The chart and mockup formats come from tools, so a page guessed for one names the tool instead.
    const guide = /(chart|mockup)/i.exec(catalogPath)?.[1].toLowerCase()
    throw new Error(
      `${label} not found: ${filePath}. ${guide ? `The ${guide} format comes from the ${guide}_guide tool. ` : ''}Available pages: ${listCatalogPaths(pages).join(', ')}`,
    )
  }
  return page
}

export async function searchCapabilityCatalogVirtualFiles({
  query,
  path: searchPath = CAPABILITY_CATALOG_BASE_URI,
  projectRoot = '',
  literal = false,
  limit = DEFAULT_SEARCH_LIMIT,
  offset = 0,
} = {}) {
  const catalogPath = normalizeCatalogUri(searchPath)
  const pages = getPagesFor(catalogPath, { projectRoot })
  const pageLimit = clampInt(limit, DEFAULT_SEARCH_LIMIT, 1, MAX_SEARCH_LIMIT)
  const pageOffset = clampInt(offset, 0, 0, 1_000_000)
  const regex = buildSafeSearchRegex(query, 'query', { literal })
  const entries = catalogPath === CAPABILITY_CATALOG_INDEX_PATH || catalogPath === BUILTIN_SKILLS_BASE_URI
    ? listCatalogPaths(pages).map((path) => [path, pages.get(path)])
    : [[catalogPath, pages.get(catalogPath)]]
  const results = []
  let totalMatchesSeen = 0
  let hasMore = false

  for (const [path, markdown] of entries) {
    if (markdown === undefined) {
      throw new Error(`Capability catalog page not found: ${searchPath}`)
    }
    const lines = String(markdown || '').split('\n')
    for (let index = 0; index < lines.length; index += 1) {
      regex.lastIndex = 0
      if (!regex.test(lines[index])) continue
      totalMatchesSeen += 1
      if (totalMatchesSeen <= pageOffset) continue
      if (results.length >= pageLimit) {
        hasMore = true
        break
      }
      results.push(`${path}:${index + 1}: ${lines[index].trim()}`)
    }
    if (hasMore) break
  }

  if (results.length === 0) return `No matches found for: ${query}`
  const header = `Showing ${results.length} match(es) for "${query}" from offset ${pageOffset} (limit=${pageLimit}).\n`
  const nextHint = hasMore
    ? `\n[More matches available. Re-run search_code with ${JSON.stringify({
      query: String(query ?? ''),
      path: searchPath,
      ...(literal === true ? { literal: true } : {}),
      offset: pageOffset + results.length,
      limit: pageLimit,
    })}]`
    : ''
  return header + results.join('\n') + nextHint
}
