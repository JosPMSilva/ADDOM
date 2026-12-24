// OpenAI charges each web search a reply makes on top of its tokens; opening or reading a found page is
// not a search. The count travels with the usage, so every cost that reads the usage can include it.
// Accepts the streamed tool outputs (action under `output`) and the raw items of a finished response.
export function withWebSearchCalls(usage, items = []) {
  const searches = (Array.isArray(items) ? items : []).filter((item) => (
    (item?.toolName === 'web_search' && item.output?.action?.type === 'search')
    || (item?.type === 'web_search_call' && item.status !== 'failed' && item.action?.type === 'search')
  )).length
  return usage && typeof usage === 'object' && searches > 0 ? { ...usage, webSearchCalls: searches } : usage
}
