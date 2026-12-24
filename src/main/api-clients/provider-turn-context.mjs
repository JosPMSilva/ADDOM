export function flattenProviderInstructionContent(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return String(content ?? '')
  return content.map((part) => {
    if (!part || typeof part !== 'object') return String(part ?? '')
    if (typeof part.text === 'string') return part.text
    try {
      return JSON.stringify(part)
    } catch {
      return String(part ?? '')
    }
  }).join('\n')
}

// The user's instruction files (ADDOM.md, AGENTS.md) travel in rows that start with these headers.
// Their text is the user's: no block pattern, runtime line or whitespace rule may read into it.
export const PROJECT_CONTEXT_HEADER = '[ADDOM Project Context]'
export const PROJECT_CONTEXT_UPDATE_HEADER = '[ADDOM Project Context Update]'
export const isProjectContextText = text => typeof text === 'string'
  && (text.startsWith(`${PROJECT_CONTEXT_HEADER}\n`) || text.startsWith(`${PROJECT_CONTEXT_UPDATE_HEADER}\n`))

const PROVIDER_PER_TURN_SYSTEM_BLOCKS = Object.freeze([
  { kind: 'brief', pattern: /^\[ADDOM EXECUTION BRIEF\]$[\s\S]*?(?:^\[ADDOM EXECUTION BRIEF END\]$|(?![\s\S]))/m },
  { kind: 'compaction', pattern: /^\[ADDOM Compaction (?:Marker|Handoff)\]$[\s\S]*?(?=^\[(?:ADDOM|MoA) [^\n]*\]$|(?![\s\S]))/m },
])
const PROVIDER_PER_TURN_RUNTIME_LINE = /^terminal_(?:tool_cycles|wait_timeouts|loop_alerts)=[^\n]*$/gm


// The execution brief, compaction awareness and terminal counters change
// turn. Left in the system prompt, any change there rewrites the system and with it
// the whole cached conversation, so they travel with the turn's request instead.
// Blocks are matched on their own start lines: the base prompt names the brief in prose.
// `blocks` lists the same per-turn parts by kind, in turnContext order.
export function splitProviderTurnContext(content = '') {
  if (Array.isArray(content)) {
    const parts = content.map(part => splitProviderTurnContext(flattenProviderInstructionContent([part])))
    return { stable: parts.map(part => part.stable).filter(Boolean).join('\n'),
      turnContext: parts.map(part => part.turnContext).filter(Boolean).join('\n\n'),
      blocks: parts.flatMap(part => part.blocks) }
  }
  const text = String(content ?? '')
  if (isProjectContextText(text)) return { stable: text, turnContext: '', blocks: [] }
  const blocks = PROVIDER_PER_TURN_SYSTEM_BLOCKS
    .flatMap(({ kind, pattern }) => [...text.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))].map(match => ({ kind, match })))
    .map(({ kind, match }) => ({ kind, start: match.index, end: match.index + match[0].length, text: match[0].trim() }))
    .sort((left, right) => left.start - right.start)
    .filter((block, index, sorted) => index === 0 || block.start >= sorted[index - 1].end)
  let stable = ''
  let cursor = 0
  for (const block of blocks) {
    stable += text.slice(cursor, block.start)
    cursor = block.end
  }
  stable += text.slice(cursor)
  const runtimeLines = stable.match(PROVIDER_PER_TURN_RUNTIME_LINE) || []
  if (runtimeLines.length > 0) stable = stable.replace(PROVIDER_PER_TURN_RUNTIME_LINE, '')
  const turnBlocks = [
    ...(runtimeLines.length > 0 ? [{ kind: 'runtime', text: ['[ADDOM Runtime Context]', ...runtimeLines].join('\n') }] : []),
    ...blocks.map(({ kind, text: blockText }) => ({ kind, text: blockText })),
  ].filter(block => block.text)
  return {
    stable: stable.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim(),
    turnContext: turnBlocks.map(block => block.text).join('\n\n'),
    blocks: turnBlocks,
  }
}
