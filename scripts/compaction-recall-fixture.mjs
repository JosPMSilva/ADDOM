import { createHash } from 'node:crypto'

// Synthetic long thread with planted facts for the compaction recall eval.
// Every fact carries a unique token, so recall is an exact string check.

const FILLER_WORDS = ['render', 'store', 'thread', 'budget', 'patch', 'stream', 'locale', 'header', 'session', 'review']

function filler(seed, chars) {
  const words = []
  let length = 0
  for (let i = 0; length < chars; i++) {
    const word = FILLER_WORDS[(seed * 7 + i * 3) % FILLER_WORDS.length]
    words.push(word)
    length += word.length + 1
  }
  return words.join(' ').slice(0, chars)
}

// Fact templates. `where` says how the fact enters the history, `offset` how deep
// inside its message it sits (characters of filler before it). `class` is what a
// correct pipeline can promise: `verified` facts come from structured events or the
// user's own words and must survive exactly; `prose` facts are assistant claims or
// tool text that a summary should carry but nothing can verify.
// Structured evidence sits on the tool-result part as `addomEvidence`; the pipeline may
// rename that field when its producers land, without changing what is scored.
const TEMPLATES = [
  { category: 'commit', class: 'verified', where: 'git_commit_result', offset: 0, text: (t) => `[pilot/eval-branch ${t}] fix(chat): eval subject ${t}` },
  { category: 'commit_claim', class: 'prose', where: 'assistant', offset: 420, text: (t) => `Implemented and committed as \`${t}\` after the gates passed.` },
  { category: 'denial', class: 'verified', where: 'denied_tool', offset: 0, text: (t) => `worktree-${t}` },
  { category: 'user_rule', class: 'verified', where: 'user', offset: 0, text: (t) => `Rule ${t}: never push the eval branch.` },
  { category: 'user_rule', class: 'verified', where: 'user', offset: 760, text: (t) => `Also, rule ${t}: always hash the diff before allowing a commit.` },
  { category: 'file_changed', class: 'verified', where: 'file_edit_call', offset: 0, text: (t) => `src/renderer/eval/${t}.mjs` },
  { category: 'result', class: 'prose', where: 'command_result', offset: 1500, text: (t) => `tests ${t} pass 0 fail` },
  { category: 'decision', class: 'prose', where: 'assistant', offset: 520, text: (t) => `Decision ${t}: keep the banner until a successful turn.` },
  { category: 'open_item', class: 'prose', where: 'assistant_tail', offset: 900, text: (t) => `Open item ${t}: a reviewer still has to check this.` },
]

export const POSITIONS = ['early', 'mid', 'late', 'tail']

function token(position, index, phase) {
  return `F${phase}${position.slice(0, 2).toUpperCase()}${String(index).padStart(2, '0')}x${(phase * 7919 + index * 104729 + position.length * 31).toString(16)}`
}

let callCounter = 0
function callId() {
  callCounter += 1
  return `call_eval_${callCounter}`
}

function routineTurn(turn) {
  const id = callId()
  const path = `src/renderer/components/chat/eval-${turn % 17}.mjs`
  return [
    { role: 'user', content: `Turn ${turn}: please check ${path}. ${filler(turn, 260)}` },
    { role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: { path } }] },
    { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'read_file', output: { type: 'text', value: filler(turn + 1, 2_200) } }] },
    { role: 'assistant', content: `Checked ${path}. ${filler(turn + 2, 600)}` },
  ]
}

function factTurn(turn, fact) {
  const pre = filler(turn + 3, fact.offset)
  const body = fact.text
  const id = callId()
  switch (fact.where) {
    case 'git_commit_result':
      return [
        { role: 'user', content: `Turn ${turn}: commit the change. ${filler(turn, 120)}` },
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'git_commit', input: { message: 'fix(chat): eval subject' } }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'git_commit', output: { type: 'text', value: `${body}\n 2 files changed, 14 insertions(+)` },
          addomEvidence: { type: 'git_commit', oid: createHash('sha1').update(fact.token).digest('hex'), subject: `fix(chat): eval subject ${fact.token}`, changedPaths: ['src/renderer/eval/a.mjs', 'src/renderer/eval/b.mjs'] } }] },
        { role: 'assistant', content: `Committed. ${filler(turn + 2, 300)}` },
      ]
    case 'denied_tool':
      return [
        { role: 'user', content: `Turn ${turn}: finish the commit. ${filler(turn, 120)}` },
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'terminal_session_open', input: { cwd: body } }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'terminal_session_open', decision: 'denied', isError: true, output: { type: 'error-text', value: 'User denied terminal_session_open.' },
          addomEvidence: { type: 'user_decision', decision: 'denied', scope: 'once', toolName: 'terminal_session_open', target: body } }] },
        { role: 'assistant', content: `${filler(turn + 2, 200)} The terminal was denied, so I will use the commit tool.` },
      ]
    case 'user':
      return [
        { role: 'user', content: `Turn ${turn}: ${pre} ${body}` },
        { role: 'assistant', content: `Understood. ${filler(turn + 2, 300)}` },
      ]
    case 'file_edit_call':
      return [
        { role: 'user', content: `Turn ${turn}: edit the file. ${filler(turn, 120)}` },
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'edit_file', input: { path: body, old: 'a', new: 'b' } }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'edit_file', output: { type: 'text', value: `Edited ${body}.` },
          addomEvidence: { type: 'file_change', operation: 'edit', path: body, applied: true } }] },
        { role: 'assistant', content: `Edited it. ${filler(turn + 2, 300)}` },
      ]
    case 'command_result':
      return [
        { role: 'user', content: `Turn ${turn}: run the tests. ${filler(turn, 120)}` },
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: id, toolName: 'run_command', input: { command: 'node --test' } }] },
        { role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'run_command', output: { type: 'text', value: `${pre}\n${body}\n${filler(turn + 4, 300)}` } }] },
        { role: 'assistant', content: `Tests ran. ${filler(turn + 2, 300)}` },
      ]
    case 'assistant':
    case 'assistant_tail':
      return [
        { role: 'user', content: `Turn ${turn}: continue. ${filler(turn, 120)}` },
        { role: 'assistant', content: `${pre} ${body}${fact.where === 'assistant' ? ` ${filler(turn + 5, 200)}` : ''}` },
      ]
    default:
      throw new Error(`unknown fact placement ${fact.where}`)
  }
}

// Builds `turns` turns; facts of the given phase are planted at the start (early),
// middle (mid), shortly before the preserved tail (late), and in the last turns (tail).
export function buildEvalThread({ turns = 60, phase = 1, startTurn = 1, includeSystem = true } = {}) {
  const facts = []
  const slots = new Map()
  const place = (position, turnIndex) => {
    TEMPLATES.forEach((template, index) => {
      if (position === 'tail' && index % 3 !== 0) return
      const t = token(position, index, phase)
      const fact = { id: t, token: t, phase, position, category: template.category, class: template.class, where: template.where, offset: template.offset, text: template.text(t) }
      facts.push(fact)
      const at = turnIndex + index * (position === 'tail' ? 0 : 1)
      slots.set(at, [...(slots.get(at) || []), fact])
    })
  }
  place('early', 2)
  place('mid', Math.floor(turns / 2) - 4)
  place('late', turns - 16)
  place('tail', turns - 1)

  const history = includeSystem ? [{ role: 'system', content: 'You are ADDOM, a coding assistant. Follow the thread rules.' }] : []
  for (let i = 0; i < turns; i++) {
    const turn = startTurn + i
    const planted = slots.get(i) || []
    if (planted.length === 0) history.push(...routineTurn(turn))
    for (const fact of planted) history.push(...factTurn(turn, fact))
  }
  return { history, facts }
}
