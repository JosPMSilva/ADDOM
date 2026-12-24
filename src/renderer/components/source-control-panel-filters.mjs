import {
  describeSourceControlEntry,
  describeSourceControlEntryForScope,
} from '../store/useSourceControlStore.js'

const SECTIONS = Object.freeze(['conflicted', 'staged', 'unstaged', 'untracked'])

export function getFilterCount(groupedEntries, filterId = 'all') {
  const id = String(filterId || 'all').trim().toLowerCase()
  if (SECTIONS.includes(id)) return groupedEntries[id].length
  return SECTIONS.reduce((sum, section) => sum + groupedEntries[section].length, 0)
}

export function hasSourceControlEntries(groupedEntries) {
  return getFilterCount(groupedEntries, 'all') > 0
}

// The list's four sections, each narrowed by the search; a filter keeps one section.
export function filterGroupedEntries(groupedEntries, activeFilter = 'all', searchValue = '') {
  const filter = SECTIONS.includes(activeFilter) ? activeFilter : 'all'
  const result = {}
  for (const section of SECTIONS) {
    const scope = section === 'staged' ? 'staged' : 'unstaged'
    result[section] = filter === 'all' || filter === section
      ? groupedEntries[section].filter((entry) => matchesEntrySearch(entry, searchValue, scope))
      : []
  }
  return result
}

export function matchesEntrySearch(entry, searchTerm = '', scope = 'unstaged') {
  const normalizedSearch = String(searchTerm || '').trim().toLowerCase()
  if (!normalizedSearch) return true
  const haystack = [
    entry?.projectRelativePath,
    entry?.previousProjectRelativePath,
    describeSourceControlEntry(entry),
    describeSourceControlEntryForScope(entry, scope),
  ]
    .filter(Boolean)
    .join('\n')
    .toLowerCase()
  return haystack.includes(normalizedSearch)
}
