// The addresses a turn's web searches brought back: the pages the model opened, and the other
// search results. Providers ask for sources to be visible and clickable beside the answer.

function readSource(value) {
  let url
  try { url = new URL(String(value || '').trim()) } catch { return null }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  // The same page is reported once per passage or page number.
  url.hash = ''
  url.searchParams.delete('utm_source')
  const host = url.hostname.replace(/^www\./, '')
  let path = url.pathname.replace(/\/$/, '')
  try { path = decodeURIComponent(path) } catch { /* shown as it came */ }
  return { url: url.href, host, path: `${path}${url.search}` }
}

export function collectTurnWebSources(activities = []) {
  const opened = new Map()
  const found = new Map()
  for (const activity of Array.isArray(activities) ? activities : []) {
    if (activity?.toolName !== 'web_search' || !activity.output || typeof activity.output !== 'object') continue
    const page = readSource(activity.output.action?.url)
    if (page && activity.isError !== true) opened.set(page.url, page)
    for (const entry of Array.isArray(activity.output.sources) ? activity.output.sources : []) {
      const source = readSource(entry?.url)
      if (source && !found.has(source.url)) found.set(source.url, source)
    }
  }
  for (const url of opened.keys()) found.delete(url)
  return { opened: [...opened.values()], found: [...found.values()] }
}
