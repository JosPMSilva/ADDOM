import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

// Bench diagnostic, off unless ADDOM_CACHE_MANIFEST names a folder: one JSONL row
// per OpenAI Responses request with hashes, sizes and tool names, never user or tool content, so a
// cache miss can be traced to the first input item that differs from an earlier
// request. ADDOM's own system and developer rows also keep their first words, so a moved or
// missing row can be named without a rerun.
const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value ?? null)).digest('hex').slice(0, 12)

const textOf = item => typeof item?.content === 'string' ? item.content
  : Array.isArray(item?.content) ? item.content.map(part => String(part?.text || '')).join('') : ''
const rowHead = item => ['system', 'developer'].includes(item?.role) ? { head: textOf(item).replace(/\s+/g, ' ').slice(0, 80) } : {}

const withoutBreakpoints = item => Array.isArray(item?.content) && item.content.some(part => part?.prompt_cache_breakpoint)
  ? { ...item, content: item.content.map(part => {
    const plain = { ...part }
    delete plain.prompt_cache_breakpoint
    return plain
  }) }
  : item

export function recordOpenAIRequestManifest(body, transport, dir = process.env.ADDOM_CACHE_MANIFEST) {
  if (!dir || !body || typeof body !== 'object') return
  try {
    const input = Array.isArray(body.input) ? body.input : []
    const items = input.map(item => {
      const plain = withoutBreakpoints(item)
      const size = JSON.stringify(plain).length
      return { kind: String(item?.role || item?.type || '?'), hash: hash(plain), chars: size, ...rowHead(item),
        ...(plain !== item ? { breakpoint: true } : {}) }
    })
    const row = { at: new Date().toISOString(), transport, model: String(body.model || ''),
      tools: hash(body.tools || []), toolsChars: JSON.stringify(body.tools || []).length,
      // Names and sizes only, so a changed tool list shows which tool changed.
      toolSizes: (Array.isArray(body.tools) ? body.tools : []).map(tool => [String(tool?.name || tool?.type || '?'), JSON.stringify(tool).length]),
      instructions: hash(body.instructions || ''), instructionsChars: String(body.instructions || '').length,
      cacheOptions: body.prompt_cache_options || null, cacheKey: body.prompt_cache_key ? hash(body.prompt_cache_key) : '',
      previousResponse: !!body.previous_response_id, toolChoice: body.tool_choice ?? null, items }
    mkdirSync(dir, { recursive: true })
    appendFileSync(path.join(dir, 'openai-requests.jsonl'), `${JSON.stringify(row)}\n`)
  } catch { /* a diagnostic never fails a request */ }
}
