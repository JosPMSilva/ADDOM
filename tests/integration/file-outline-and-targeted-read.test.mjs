import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { executeTool } from '../../src/main/tools/fs-tool-executor.mjs'
import { disposeFileToolWorker } from '../../src/main/tools/file-tools-worker-runner.mjs'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { clearThreadFileRevisionContextsForTests } from '../../src/main/tools/file-revision-context.mjs'
import { executeApprovedToolStep } from '../../src/main/chat/chat-stream-tool-execution.mjs'
import { executeOpenAILocalRuntimeTool, isOpenAILocalRuntimeToolName } from '../../src/main/api-clients/openai-local-runtime-tools.mjs'
import { noteToolReadProgress, listUnfinishedReads, resetTurnReadProgressForTests } from '../../src/main/chat/turn-read-progress.mjs'
import { buildExplorationToolCallBatchSignature } from '../../src/main/chat/repeated-tool-call-guard.mjs'
import { KEPT_TAIL_MAX_MESSAGES, keptTailRawAllowance, keptTailStart } from '../../src/main/chat/continuity/kept-tail.mjs'
import { checkpointMessageText } from '../../src/main/chat/continuity/checkpoint-message.mjs'
import { buildWorkingSetContext } from '../../src/main/chat/continuity/working-set-outline.mjs'
import { approvePlan, writeManagedPlanDocument, savePlanDirection } from '../../src/main/chat/plan-runtime-state.mjs'
import { buildManagedPlanImplementationPrompt } from '../../src/common/chat/managed-plan-implementation-prompt.mjs'

async function createFixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-outline-read-'))
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await fs.mkdir(path.join(root, 'packages', 'core', 'src'), { recursive: true })
  await fs.mkdir(path.join(root, 'docs'), { recursive: true })

  const tsFile = [
    'import { Database } from "sqlite"',
    '',
    'export interface EventRecord {',
    '  id: string',
    '  kind: string',
    '}',
    '',
    'export type EventFilter = { kind?: string; limit?: number }',
    '',
    '/** Appends and queries events in SQLite. */',
    'export class SqliteEventStore {',
    '  constructor(private readonly db: Database) {}',
    '',
    '  async append(record: EventRecord): Promise<void> {',
    '    const sql = "INSERT INTO events VALUES (?, ?)"',
    '    await this.db.run(sql, record.id, record.kind)',
    '  }',
    '',
    '  query(filter: EventFilter): EventRecord[] {',
    '    return this.db.all(filter.kind || "")',
    '  }',
    '}',
    '',
    'function internalHelper(x: number): number {',
    '  return x * 2',
    '}',
    '',
    'export const formatEvent = (record: EventRecord): string => `${record.id}:${record.kind}`',
    '',
  ].join('\n')

  const mdFile = [
    '# Bosun Plan',
    '',
    '## Phase 1: Core Domain',
    'Implement domain types.',
    '```markdown',
    '## Fake Heading Inside Fence',
    '```',
    'Finish Phase 1 checks.',
    '',
    '## Phase 2: Event Store',
    'Implement SQLite event store.',
    'Add migrations and indexes.',
    '',
    '### Phase 2.1: Replay',
    'Replay ordered events.',
    '',
    '## Phase 3: Verification',
    'Run full test suite.',
    '',
  ].join('\n')

  const pyFile = [
    'import os',
    '',
    'class WorkerPool:',
    '    def __init__(self, size: int):',
    '        self.size = size',
    '',
    '    async def submit(self, job):',
    '        return job',
    '',
    'def _private_helper():',
    '    return 1',
    '',
    'def run_worker():',
    '    return WorkerPool(4)',
    '',
  ].join('\n')

  const bigLines = Array.from({ length: 300 }, (_, i) => `line_${i + 1} = ${i === 20 ? 'NEEDLE_TOKEN' : 'filler'}`).join('\n')

  await fs.writeFile(path.join(root, 'packages', 'core', 'src', 'event-store.ts'), tsFile, 'utf8')
  await fs.writeFile(path.join(root, 'docs', 'plan.md'), mdFile, 'utf8')
  await fs.writeFile(path.join(root, 'worker.py'), pyFile, 'utf8')
  await fs.writeFile(path.join(root, 'big.txt'), bigLines, 'utf8')
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', scripts: { test: 'node --test' } }, null, 2) + '\n', 'utf8')

  const fileRevisionContext = new Map()
  return {
    root,
    fileRevisionContext,
    call: (name, input, opts = {}) => executeTool(root, name, input, { fileRevisionContext, ...opts }),
  }
}

test('file_outline extracts TS AST, Markdown sections, Python, and JSON symbols without granting edit revision', async t => {
  const { call } = await createFixture(t)

  const tsOutline = (await call('file_outline', { path: 'packages/core/src/event-store.ts' })).result
  assert.match(tsOutline, /export interface EventRecord/)
  assert.match(tsOutline, /export type EventFilter/)
  assert.match(tsOutline, /export class SqliteEventStore/)
  assert.match(tsOutline, /async append\(record: EventRecord\): Promise<void>/)
  assert.match(tsOutline, /function internalHelper/)
  assert.match(tsOutline, /export const formatEvent/)

  const exportedOnly = (await call('file_outline', { path: 'packages/core/src/event-store.ts', exported_only: true })).result
  assert.match(exportedOnly, /SqliteEventStore/)
  assert.equal(exportedOnly.includes('internalHelper'), false, 'exported_only hides non-exported helpers')

  const mdOutline = (await call('file_outline', { path: 'docs/plan.md' })).result
  assert.match(mdOutline, /L3-9 ## Phase 1: Core Domain/)
  assert.match(mdOutline, /L10-16 ## Phase 2: Event Store/)
  assert.match(mdOutline, /L17-18 ## Phase 3: Verification/)
  assert.equal(mdOutline.includes('Fake Heading Inside Fence'), false, 'fenced headings are ignored')

  const pyOutline = (await call('file_outline', { path: 'worker.py' })).result
  assert.match(pyOutline, /class WorkerPool/)
  assert.match(pyOutline, /async def submit/)
  assert.match(pyOutline, /def run_worker/)

  const jsonOutline = (await call('file_outline', { path: 'package.json' })).result
  assert.match(jsonOutline, /"name"/)
  assert.match(jsonOutline, /"scripts"/)

  // Outlining a file does not replace reading actual lines before editing.
  await assert.rejects(
    call('edit_file', { path: 'packages/core/src/event-store.ts', old_text: 'return x * 2', new_text: 'return x * 3' }),
    { code: 'file_inspection_required' },
  )
})

test('read_file supports symbol, anchor_line, and start_line/end_line targeted reads while keeping plain reads backward compatible', async t => {
  const { call, root } = await createFixture(t)

  // Plain read_file returns raw text (no line prefixes).
  const raw = (await call('read_file', { path: 'worker.py' })).result
  assert.ok(raw.startsWith('import os\n'))

  // Targeted symbol read on TS method includes exact lines and records revision for edit_file.
  const methodRead = (await call('read_file', { path: 'packages/core/src/event-store.ts', symbol: 'SqliteEventStore.append' })).result
  assert.match(methodRead, /^packages\/core\/src\/event-store\.ts \(lines 14-17 of \d+\)/)
  assert.match(methodRead, /14\t\s+async append/)
  assert.equal(methodRead.includes('internalHelper'), false)

  // Because targeted read_file records the full streaming SHA-256 revision, edit_file succeeds immediately.
  await call('edit_file', {
    path: 'packages/core/src/event-store.ts',
    old_text: 'INSERT INTO events VALUES (?, ?)',
    new_text: 'INSERT INTO events (id, kind) VALUES (?, ?)',
  })
  assert.match(await fs.readFile(path.join(root, 'packages/core/src/event-store.ts'), 'utf8'), /INSERT INTO events \(id, kind\)/)

  // Targeted symbol read on Markdown heading reads the full section including subheadings.
  const phase2 = (await call('read_file', { path: 'docs/plan.md', symbol: 'Phase 2: Event Store' })).result
  assert.match(phase2, /Phase 2: Event Store/)
  assert.match(phase2, /Phase 2\.1: Replay/)
  assert.equal(phase2.includes('Phase 3: Verification'), false)

  // Targeted anchor_line read resolves the enclosing function/method cleanly.
  const anchorRead = (await call('read_file', { path: 'packages/core/src/event-store.ts', anchor_line: 25 })).result
  assert.match(anchorRead, /24\tfunction internalHelper/)
  assert.match(anchorRead, /25\t\s+return x \* 2/)

  // Missing symbol throws a typed error with candidate symbols instead of succeeding silently.
  await assert.rejects(
    call('read_file', { path: 'packages/core/src/event-store.ts', symbol: 'nonExistentSymbol' }),
    (err) => err?.code === 'symbol_not_found' && /Candidates:/.test(err.message),
  )

  // Deliberate targeted reads (symbol, anchor, explicit start_line+end_line) do NOT pollute
  // Turn State "shown in part" progress; only reads cut short by a cap do.
  resetTurnReadProgressForTests()
  const explicitRangeRes = (await call('read_file', { path: 'big.txt', start_line: 1, end_line: 10 })).result
  assert.equal(explicitRangeRes.includes('Continue with start_line='), false, 'explicit range needs no truncation footer')
  noteToolReadProgress({ threadId: 't-rp', turnId: 'u1', projectRoot: root, toolName: 'read_file', input: { path: 'big.txt', start_line: 1, end_line: 10 }, result: explicitRangeRes })
  noteToolReadProgress({ threadId: 't-rp', turnId: 'u1', projectRoot: root, toolName: 'read_file', input: { path: 'packages/core/src/event-store.ts', symbol: 'SqliteEventStore.append' }, result: methodRead })
  assert.equal(listUnfinishedReads({ threadId: 't-rp', turnId: 'u1' }).length, 0, 'deliberate targeted reads do not churn Turn State read status')

  // Defaulted-end ranged read on a 300-line file emits a continuation footer and IS tracked as partial.
  const defaultedRangeRes = (await call('read_file', { path: 'big.txt', start_line: 1 })).result
  assert.match(defaultedRangeRes, /\[Showing lines 1-250 of 300\. Continue with start_line=251\.\]$/)
  noteToolReadProgress({ threadId: 't-rp', turnId: 'u1', projectRoot: root, toolName: 'read_file', input: { path: 'big.txt', start_line: 1 }, result: defaultedRangeRes })
  const unfinished = listUnfinishedReads({ threadId: 't-rp', turnId: 'u1' })
  assert.equal(unfinished.length, 1)
  assert.equal(unfinished[0].covered, '1-250')
  resetTurnReadProgressForTests()

  // Repeated-tool-call guard distinguishes targeted slices of the same file.
  const sigA = buildExplorationToolCallBatchSignature([{ name: 'read_file', input: { path: 'docs/plan.md', symbol: 'Phase 1' } }])
  const sigB = buildExplorationToolCallBatchSignature([{ name: 'read_file', input: { path: 'docs/plan.md', symbol: 'Phase 2' } }])
  assert.notEqual(sigA, sigB)
})

test('search_code supports output_mode, context_lines, and glob; grep_file supports up to 15 context lines', async t => {
  t.after(() => disposeFileToolWorker())
  const { call } = await createFixture(t)

  const filesOnly = (await call('search_code', { query: 'EventRecord', output_mode: 'files_with_matches' })).result
  assert.match(filesOnly, /Showing 1 matching file\(s\)/)
  assert.match(filesOnly, /packages\/core\/src\/event-store\.ts/)

  const counts = (await call('search_code', { query: 'EventRecord', output_mode: 'count' })).result
  assert.match(counts, /Showing 1 file match count\(s\)/)
  assert.match(counts, /packages\/core\/src\/event-store\.ts: 4/)

  const withCtx = (await call('search_code', { query: 'INSERT INTO events', context_lines: 2, glob: 'packages/core/**/*.ts' })).result
  assert.match(withCtx, /packages\/core\/src\/event-store\.ts:15:/)
  assert.match(withCtx, /> 15\t.*INSERT INTO events/)
  assert.match(withCtx, /14\t.*async append/)
  assert.match(withCtx, /16\t.*this\.db\.run/)

  const globMiss = (await call('search_code', { query: 'EventRecord', glob: '*.py' })).result
  assert.match(globMiss, /No matches found/)

  const deepGrep = (await call('grep_file', { path: 'big.txt', pattern: 'NEEDLE_TOKEN', context_lines: 12 })).result
  assert.match(deepGrep, /> 21\tline_21 = NEEDLE_TOKEN/)
  assert.match(deepGrep, / 9\tline_9 = filler/)
  assert.match(deepGrep, / 33\tline_33 = filler/)

  // Validator clamps search_code.context_lines cleanly to [0, 15].
  const validated = validateToolInput('search_code', { query: 'foo', context_lines: 40, output_mode: 'content' })
  assert.equal(validated.success, true)
  assert.equal(validated.value.context_lines, 15)
})

test('thread-scoped fileRevisionContext lets follow-up turns edit unchanged files while catching disk edits', async t => {
  clearThreadFileRevisionContextsForTests()
  const { root } = await createFixture(t)
  const target = path.join(root, 'worker.py')
  const runStep = (name, input, { threadId, loop }) => executeApprovedToolStep({
    tc: { name },
    toolInput: input,
    projectFolder: root,
    providerId: 'deepseek',
    activeThreadId: threadId,
    loop,
    helpers: {
      executeTool,
      executeOpenAILocalRuntimeTool,
      isOpenAILocalRuntimeToolName,
      resolveToolWriteArtifactMeta: async () => null,
      isAbortError: () => false,
    },
  })

  // Turn 1 reads worker.py in thread-A.
  const loop1 = { abortController: new AbortController() }
  assert.equal((await runStep('read_file', { path: 'worker.py', start_line: 1, end_line: 14 }, { threadId: 'thread-A', loop: loop1 })).isError, false)

  // Turn 2 (brand new loop, same thread-A) edits worker.py without redundant re-read.
  const loop2 = { abortController: new AbortController() }
  const edited = await runStep('edit_file', { path: 'worker.py', old_text: 'return WorkerPool(4)', new_text: 'return WorkerPool(8)' }, { threadId: 'thread-A', loop: loop2 })
  assert.equal(edited.isError, false, edited.result)
  assert.match(await fs.readFile(target, 'utf8'), /WorkerPool\(8\)/)

  // A different thread (thread-B) never inherits thread-A's revision.
  const loopB = { abortController: new AbortController() }
  const blockedOtherThread = await runStep('edit_file', { path: 'worker.py', old_text: 'WorkerPool(8)', new_text: 'WorkerPool(2)' }, { threadId: 'thread-B', loop: loopB })
  assert.equal(blockedOtherThread.isError, true)
  assert.equal(blockedOtherThread.fileRevisionError?.code, 'file_inspection_required')

  // External disk modification between turns is STILL caught as stale in thread-A.
  await fs.writeFile(target, 'external_change = True\n', 'utf8')
  const loop3 = { abortController: new AbortController() }
  const stale = await runStep('edit_file', { path: 'worker.py', old_text: 'external_change', new_text: 'edited' }, { threadId: 'thread-A', loop: loop3 })
  assert.equal(stale.isError, true)
  assert.equal(stale.fileRevisionError?.code, 'file_revision_stale')
  clearThreadFileRevisionContextsForTests()
})

test('keptTailStart caps long-turn clipped stubs without a boundary cliff, and working-set preserves active files and approved plan outline', async t => {
  const { root } = await createFixture(t)

  // 90 clipped tool steps totaling 11,970 vs 12,060 tokens (straddling keep=12,000) both stay bounded to KEPT_TAIL_MAX_MESSAGES,
  // and even without a message cap (maxMessages: 0) there is no 2x cliff jump across keep=12,000.
  const below = Array.from({ length: 90 }, (_, i) => ({ role: i % 2 ? 'tool' : 'assistant', size: 133 }))
  const above = Array.from({ length: 90 }, (_, i) => ({ role: i % 2 ? 'tool' : 'assistant', size: 134 }))
  const startBelow = keptTailStart(below, { size: r => r.size, isUser: r => r.role === 'user', keep: 12_000 })
  const startAbove = keptTailStart(above, { size: r => r.size, isUser: r => r.role === 'user', keep: 12_000 })
  assert.ok(below.length - startBelow <= KEPT_TAIL_MAX_MESSAGES, `kept ${below.length - startBelow} <= ${KEPT_TAIL_MAX_MESSAGES}`)
  assert.ok(above.length - startAbove <= KEPT_TAIL_MAX_MESSAGES, `kept ${above.length - startAbove} <= ${KEPT_TAIL_MAX_MESSAGES}`)
  assert.equal(below.length - startBelow, above.length - startAbove, 'no cliff jump across the keep threshold')

  const smoothBelow = keptTailStart(below, { size: r => r.size, isUser: r => r.role === 'user', keep: 12_000, maxMessages: 0 })
  const smoothAbove = keptTailStart(above, { size: r => r.size, isUser: r => r.role === 'user', keep: 12_000, maxMessages: 0 })
  const keptTokBelow = below.slice(smoothBelow).reduce((s, r) => s + r.size, 0)
  const keptTokAbove = above.slice(smoothAbove).reduce((s, r) => s + r.size, 0)
  assert.ok(Math.abs(keptTokAbove - keptTokBelow) < 300, `smooth transition across keep: ${keptTokBelow} vs ${keptTokAbove}`)
  assert.equal(keptTailRawAllowance(12_000), Math.floor(12_000 / 1.15))

  // 12 edited test files must not crowd out frequently referenced core source modules, and
  // exported-only compact lines omit local private helpers when exports exist.
  await fs.mkdir(path.join(root, 'packages', 'cli', 'test'), { recursive: true })
  const testEditSources = []
  for (let i = 0; i < 12; i += 1) {
    const rel = `packages/cli/test/suite-${i}.test.ts`
    await fs.writeFile(path.join(root, rel), `const BIN = 'x'\nfunction helper${i}() { return ${i} }\n`, 'utf8')
    testEditSources.push({
      eventId: 100 + i,
      kind: 'tool_result',
      meta: { toolName: 'write_file', toolInput: { path: rel }, decision: 'approved', isError: false },
    })
  }

  // Create and approve a managed plan for this fixture thread.
  const threadId = `ws-plan-${Date.now()}`
  const planDoc = await fs.readFile(path.join(root, 'docs', 'plan.md'), 'utf8')
  const dir = savePlanDirection(root, {
    summary: 'Build Bosun',
    draft_recommended_plan: true,
    recommendation: { profile: 'implementation', rationale: 'Direct implementation.' },
    expected_revision: 0,
  }, { threadId })
  const drafted = writeManagedPlanDocument(root, { content: planDoc, expected_revision: dir.plan.revision }, { threadId })
  approvePlan(root, { expected_revision: drafted.plan.revision }, { threadId })

  const sources = [
    {
      eventId: 10,
      kind: 'tool_result',
      meta: { toolName: 'edit_file', toolInput: { path: 'packages/core/src/event-store.ts' }, decision: 'approved', isError: false },
    },
    {
      eventId: 11,
      kind: 'tool_result',
      meta: { toolName: 'read_file', toolInput: { path: 'worker.py' }, decision: 'approved', isError: false },
    },
  ]

  // When headRequests is empty (e.g. follow-up turn checkpoints), working-set carries BOTH the active plan outline
  // AND core referenced source files (ahead of 12 edited test files) with exported APIs only.
  const ws = await buildWorkingSetContext({ threadId, projectRoot: root, sources: [...sources, ...testEditSources], headRequests: [] })
  assert.match(ws.text, /Active approved plan/)
  assert.match(ws.text, /## Phase 2: Event Store/)
  assert.match(ws.text, /packages\/core\/src\/event-store\.ts.*SqliteEventStore/)
  assert.equal(ws.text.includes('internalHelper'), false, 'exported-first summary omits non-exported helper when exports exist')
  assert.match(ws.text, /worker\.py.*WorkerPool/)
  assert.ok(ws.text.indexOf('event-store.ts') < ws.text.indexOf('suite-0.test.ts') || !ws.text.includes('suite-0.test.ts'),
    'core source files rank ahead of test files')
  assert.ok(ws.files.some(f => f.path === 'worker.py' && f.reads >= 1), 'persisted workingSetFiles retains read counts across compactions')

  // When headRequests already holds the compacted managed plan outline, working-set does not duplicate the plan outline.
  const planHeadPrompt = buildManagedPlanImplementationPrompt({
    handoff: { planId: drafted.plan.planId, revision: 3, threadId, planPath: '.addom/plans/bosun.md' },
    content: planDoc,
  })
  const wsWithHead = await buildWorkingSetContext({
    threadId,
    projectRoot: root,
    sources,
    headRequests: [{ role: 'user', content: planHeadPrompt }],
  })
  assert.equal(wsWithHead.text.includes('Active approved plan'), false)
  assert.match(wsWithHead.text, /SqliteEventStore/)

  // Once an approved plan finishes and headRequests carries no plan outline, an actively read
  // .addom/plans/*.md ranks as an ordinary project doc with ## section line spans instead of being
  // demoted to config tier behind unrelated source/test files.
  const { syncApprovedPlanTasks } = await import('../../src/main/chat/plan-runtime-state.mjs')
  await fs.mkdir(path.join(root, '.addom', 'plans'), { recursive: true })
  const managedCopy = '.addom/plans/bosun.md'
  await fs.writeFile(path.join(root, managedCopy), planDoc, 'utf8')
  const finishedThreadId = `ws-finished-plan-${Date.now()}`
  const fDir = savePlanDirection(root, {
    summary: 'Build Bosun M1',
    draft_recommended_plan: true,
    recommendation: { profile: 'implementation', rationale: 'Direct implementation.' },
    expected_revision: 0,
  }, { threadId: finishedThreadId })
  const fDraft = writeManagedPlanDocument(root, { content: planDoc, expected_revision: fDir.plan.revision }, { threadId: finishedThreadId })
  approvePlan(root, { expected_revision: fDraft.plan.revision }, { threadId: finishedThreadId })
  syncApprovedPlanTasks(root, [{ content: 'Finish M1', status: 'completed' }], { threadId: finishedThreadId })
  const finishedPlanSources = [
    ...sources,
    ...testEditSources,
    { eventId: 201, kind: 'tool_result', meta: { toolName: 'read_file', toolInput: { path: managedCopy }, decision: 'approved', isError: false } },
    { eventId: 202, kind: 'tool_result', meta: { toolName: 'read_file', toolInput: { path: managedCopy }, decision: 'approved', isError: false } },
  ]
  const wsFinished = await buildWorkingSetContext({
    threadId: finishedThreadId,
    projectRoot: root,
    sources: finishedPlanSources,
    headRequests: [],
  })
  assert.equal(wsFinished.text.includes('Active approved plan'), false, 'finished plan does not render Active approved plan (D116)')
  assert.match(wsFinished.text, /\.addom\/plans\/bosun\.md.*Phase 1: Core Domain \[L3-9\].*Phase 2: Event Store \[L10-16\]/,
    'actively read finished plan ranks in Active workspace files with ## section line spans')

  // checkpointMessageText renders <working-set> cleanly between summary and latest-messages.
  const rendered = checkpointMessageText('## Goal\nShip it.', 'User: hi', ws.text)
  assert.match(rendered, /<conversation-summary>[\s\S]*<working-set>[\s\S]*<latest-messages>/)
  assert.equal(checkpointMessageText('S', 'R', '').includes('<working-set>'), false)
})

test('file_outline parsers cover TS overloads/properties/CJS, Python multiline/docstrings, Go/Rust/C, minified JSON, YAML, TOML, and reject short fuzzy code matches', async t => {
  const { call, root } = await createFixture(t)
  const { extractFileOutline, locateSymbolRange } = await import('../../src/main/tools/file-outline.mjs')

  // 1) TS overloads, getter/setter, interface properties, destructured export, CommonJS, anonymous default
  const tsRich = [
    'export interface Config {',
    '  host: string',
    '  port: number',
    '}',
    'export function parse(x: string): number',
    'export function parse(x: number): number',
    'export function parse(x: string | number): number { return Number(x) }',
    'export class Box {',
    '  get value(): number { return 1 }',
    '  set value(v: number) {}',
    '}',
    'export const { alpha, beta } = { alpha: 1, beta: 2 }',
    'function validatePid(id: string) { return id }',
    'export default function() { return true }',
  ].join('\n')
  const tsOut = extractFileOutline(tsRich, 'rich.ts')
  assert.equal(tsOut.symbols.filter(s => s.qualifiedName === 'parse').length, 1, 'TS overloads collapsed')
  assert.equal(tsOut.symbols.filter(s => s.qualifiedName === 'Box.value').length, 1, 'get/set collapsed')
  assert.ok(tsOut.symbols.some(s => s.qualifiedName === 'Config.host'), 'interface properties extracted')
  assert.ok(tsOut.symbols.some(s => s.name === 'alpha') && tsOut.symbols.some(s => s.name === 'beta'), 'destructured exports extracted')
  assert.ok(tsOut.symbols.some(s => s.name === 'default'), 'anonymous default export extracted')
  assert.equal(locateSymbolRange(tsRich, 'rich.ts', 'id').found, false, 'short code query "id" must never fuzzy-match validatePid')

  // 2) Python multiline def + fake def inside triple-quoted docstring
  const pyRich = [
    '"""',
    'def fake_inside_docstring():',
    '    pass',
    '"""',
    'def real_multiline(',
    '    a: int = max(1, 2),',
    '    b: str = "x",',
    ') -> int:',
    '    return a',
  ].join('\n')
  const pyOut = extractFileOutline(pyRich, 'rich.py')
  assert.equal(pyOut.symbols.some(s => s.name === 'fake_inside_docstring'), false)
  assert.ok(pyOut.symbols.some(s => s.name === 'real_multiline' && s.startLine === 5 && s.endLine === 9))

  // 3) Go generics, method receiver, and URL inside string literal
  const goSrc = [
    'package main',
    'func Map[T any](xs []T) []T {',
    '  url := "https://example.com/{not-a-brace}"',
    '  _ = url',
    '  return xs',
    '}',
    'func (s *Store) Get(k string) string {',
    '  return k',
    '}',
  ].join('\n')
  const goOut = extractFileOutline(goSrc, 'main.go')
  assert.ok(goOut.symbols.some(s => s.name === 'Map' && s.endLine === 6))
  assert.ok(goOut.symbols.some(s => s.qualifiedName === 'Store.Get' && s.endLine === 9))

  // 4) Rust lifetimes ('a must not open a char literal) + pub const fn
  const rsSrc = [
    "pub struct Parser<'a> { src: &'a str }",
    "impl<'a> Parser<'a> {",
    '  pub const fn version() -> u32 {',
    '    1',
    '  }',
    '}',
  ].join('\n')
  const rsOut = extractFileOutline(rsSrc, 'lib.rs')
  assert.ok(rsOut.symbols.some(s => s.name.startsWith('Parser') && s.kind === 'impl' && s.endLine === 6))
  assert.ok(rsOut.symbols.some(s => s.name === 'version'))

  // 5) Plain C function + #include not pulled into leading comment + inline /* note */ not pulled in
  const cSrc = [
    '#include <stdio.h>',
    'int first(void) { return 1; } /* inline note */',
    'static int compute(int x) {',
    '  return x + 1;',
    '}',
  ].join('\n')
  const cOut = extractFileOutline(cSrc, 'calc.c')
  const compute = cOut.symbols.find(s => s.name === 'compute')
  assert.ok(compute && compute.startLine === 3 && compute.docStartLine === 3 && compute.endLine === 5)

  // 6) Minified JSON, YAML quoted keys/URLs, TOML table vs array
  const minJson = extractFileOutline('{"alpha":1,"beta":{"x":2}}', 'min.json')
  assert.ok(minJson.symbols.some(s => s.name === 'alpha') && minJson.symbols.some(s => s.name === 'beta'))
  const yamlOut = extractFileOutline('"foo:bar": 1\nhttps://example.com: ignore\nservice:\n  port: 80\n', 'cfg.yaml')
  assert.ok(yamlOut.symbols.some(s => s.name === 'foo:bar') && yamlOut.symbols.some(s => s.name === 'service'))
  assert.equal(yamlOut.symbols.some(s => s.name.startsWith('http')), false)
  const tomlOut = extractFileOutline('items = [\n["not_table"]\n]\n[server]\nport = 8080\n', 'cfg.toml')
  assert.ok(tomlOut.symbols.some(s => s.name === 'server'))
  assert.equal(tomlOut.symbols.some(s => s.name.includes('not_table')), false)

  // 7) Large >501-line symbol emits [Stopped at line ... Continue with start_line=...],
  // anchor_line past EOF & windowed note, and the read-mode order when several are set.
  const hugeLines = ['export function giantFn() {', ...Array.from({ length: 540 }, (_, i) => `  const v${i} = ${i}`), '}']
  await fs.writeFile(path.join(root, 'huge.ts'), hugeLines.join('\n') + '\n', 'utf8')
  const giantRead = (await call('read_file', { path: 'huge.ts', symbol: 'giantFn' })).result
  assert.match(giantRead, /\[Stopped at line 501:.*Continue with start_line=502\.\]/, 'large symbol must emit continuation footer')

  const windowedAnchor = (await call('read_file', { path: 'huge.ts', anchor_line: 250 })).result
  assert.match(windowedAnchor, /\[Windowed around line 250 inside giantFn/)
  const pastEndAnchor = (await call('read_file', { path: 'huge.ts', anchor_line: 9999 })).result
  assert.match(pastEndAnchor, /anchor_line 9999 is past the end/)

  await assert.rejects(call('read_file', { path: 'huge.ts', start_line: 20, end_line: 10 }), { code: 'invalid_input' })
  // Several read modes in one call: the range wins, then symbol; the result names what it set aside.
  const rangeOverAll = (await call('read_file', { path: 'huge.ts', start_line: 1, end_line: 15, symbol: 'giantFn', anchor_line: 200, start_column: 1 })).result
  assert.match(rangeOverAll, /^huge\.ts \(lines 1-15 of 542\)/)
  assert.match(rangeOverAll, /\[Ignored symbol and anchor_line: read_file uses one mode per call/)
  const rangeOverAnchor = (await call('read_file', { path: 'huge.ts', start_line: 1, end_line: 15, anchor_line: 1 })).result
  assert.match(rangeOverAnchor, /^huge\.ts \(lines 1-15 of 542\)/)
  assert.match(rangeOverAnchor, /\[Ignored anchor_line:/)
  const symbolOverAnchor = (await call('read_file', { path: 'huge.ts', symbol: 'giantFn', anchor_line: 250 })).result
  assert.match(symbolOverAnchor, /\[Stopped at line 501:/)
  assert.match(symbolOverAnchor, /\[Ignored anchor_line:/)
  assert.doesNotMatch(symbolOverAnchor, /Windowed around/)
  const plainRange = (await call('read_file', { path: 'huge.ts', start_line: 1, end_line: 15 })).result
  assert.doesNotMatch(plainRange, /Ignored/)
})

test('search_code globs, context rolling buffer, read-progress completion, loop-guard, context facts, MoA class, and renderer UI', async t => {
  t.after(() => disposeFileToolWorker())
  const { call, root } = await createFixture(t)
  const { isToolFileFactCurrent, buildToolContextFacts } = await import('../../src/main/chat/tool-context-facts.mjs')
  const { resolveToolFailureDiagnostics } = await import('../../src/main/chat/tool-failure-classifier.mjs')
  const { resolveAgentToolClass } = await import('../../src/main/moa/agent-runtime-tool-class.mjs')
  const { agentToolInputSummary } = await import('../../src/common/agents/agent-tool-input-summary.mjs')
  const { recoveredExecutionFailures } = await import('../../src/renderer/components/chat/execution-collapsed-summary.mjs')

  // Non-whitelisted extension via glob + binary skip + **/ root match + brace alternation + strict * + explicit hidden dir
  await fs.writeFile(path.join(root, 'schema.prisma'), 'model User {\n  id String @id\n}\n', 'utf8')
  await fs.writeFile(path.join(root, 'root-entry.ts'), 'export const ROOT_HIT = 1\n', 'utf8')
  await fs.mkdir(path.join(root, 'src', 'deep'), { recursive: true })
  await fs.writeFile(path.join(root, 'src', 'top.ts'), 'export const STRICT_STAR = 1\n', 'utf8')
  await fs.writeFile(path.join(root, 'src', 'deep', 'nested.ts'), 'export const STRICT_STAR = 2\n', 'utf8')
  await fs.mkdir(path.join(root, '.github', 'workflows'), { recursive: true })
  await fs.writeFile(path.join(root, '.github', 'workflows', 'ci.yml'), 'name: CI_WORKFLOW_HIT\n', 'utf8')
  await fs.writeFile(path.join(root, 'ctx.txt'), [
    'L1', 'L2', 'L3 HIT_ONE', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9 HIT_TWO', 'L10', 'L11',
  ].join('\n') + '\n', 'utf8')

  const prismaSearch = (await call('search_code', { query: 'model User', glob: '*.prisma' })).result
  assert.match(prismaSearch, /schema\.prisma:1:/)
  const globstarRoot = (await call('search_code', { query: 'ROOT_HIT', glob: '**/*.ts' })).result
  assert.match(globstarRoot, /root-entry\.ts:1:/)
  const braceGlob = (await call('search_code', { query: 'ROOT_HIT', glob: '*.{ts,tsx}' })).result
  assert.match(braceGlob, /root-entry\.ts:1:/)
  const strictStar = (await call('search_code', { query: 'STRICT_STAR', glob: 'src/*.ts' })).result
  assert.match(strictStar, /src\/top\.ts:1:/)
  assert.equal(strictStar.includes('nested.ts'), false, 'single * in src/*.ts must not cross directories')
  const hiddenGlob = (await call('search_code', { query: 'CI_WORKFLOW_HIT', glob: '.github/**/*.yml' })).result
  assert.match(hiddenGlob, /\.github\/workflows\/ci\.yml:1:/)

  // Rolling before-context buffer preserves leading context on second match group and uses "match group(s)".
  const ctxSearch = (await call('search_code', { query: 'HIT_', glob: 'ctx.txt', context_lines: 2 })).result
  assert.match(ctxSearch, /Showing 2 match group\(s\)/)
  assert.match(ctxSearch, / {2}7\tL7\n {2}8\tL8\n> 9\tL9 HIT_TWO/, 'rolling before buffer keeps L7 and L8 before second match')

  // Completing a paged defaulted-end read_file clears it from turn-read-progress, and literal body text never false-positives.
  resetTurnReadProgressForTests()
  const p1 = (await call('read_file', { path: 'big.txt', start_line: 1 })).result
  noteToolReadProgress({ threadId: 't-complete', turnId: 'u1', projectRoot: root, toolName: 'read_file', input: { path: 'big.txt', start_line: 1 }, result: p1 })
  assert.equal(listUnfinishedReads({ threadId: 't-complete', turnId: 'u1' }).length, 1)
  const p2 = (await call('read_file', { path: 'big.txt', start_line: 251 })).result
  noteToolReadProgress({ threadId: 't-complete', turnId: 'u1', projectRoot: root, toolName: 'read_file', input: { path: 'big.txt', start_line: 251 }, result: p2 })
  assert.equal(listUnfinishedReads({ threadId: 't-complete', turnId: 'u1' }).length, 0, 'completing paged read clears Turn State')

  await fs.writeFile(path.join(root, 'fake-footer.txt'), 'line 1\n[Stopped at line 1: fake body text]\nline 3\nline 4\nline 5\n', 'utf8')
  const fakeRead = (await call('read_file', { path: 'fake-footer.txt', start_line: 1, end_line: 3 })).result
  noteToolReadProgress({ threadId: 't-complete', turnId: 'u1', projectRoot: root, toolName: 'read_file', input: { path: 'fake-footer.txt', start_line: 1, end_line: 3 }, result: fakeRead })
  assert.equal(listUnfinishedReads({ threadId: 't-complete', turnId: 'u1' }).length, 0, 'body text matching footer pattern does not trigger tracking')
  resetTurnReadProgressForTests()

  // Repeated-tool-call guard distinguishes disjoint small ranges and defaulted read_file ranges.
  const rSmall1 = buildExplorationToolCallBatchSignature([{ name: 'read_file', input: { path: 'big.txt', start_line: 1, end_line: 20 } }])
  const rSmall2 = buildExplorationToolCallBatchSignature([{ name: 'read_file', input: { path: 'big.txt', start_line: 21, end_line: 40 } }])
  const rSmall3 = buildExplorationToolCallBatchSignature([{ name: 'read_file', input: { path: 'big.txt', start_line: 41, end_line: 55 } }])
  assert.notEqual(rSmall1, rSmall2)
  assert.notEqual(rSmall2, rSmall3)
  assert.notEqual(
    buildExplorationToolCallBatchSignature([{ name: 'grep_file', input: { path: 'big.txt', pattern: 'a.b', literal: false, context_lines: 0 } }]),
    buildExplorationToolCallBatchSignature([{ name: 'grep_file', input: { path: 'big.txt', pattern: 'a.b', literal: true, context_lines: 3 } }]),
  )

  // Targeted read_file tool-context fact verifies slice against disk (true when unchanged, false after edit).
  const sliceRes = (await call('read_file', { path: 'worker.py', start_line: 3, end_line: 5 })).result
  const sliceFact = buildToolContextFacts({ toolName: 'read_file', toolInput: { path: 'worker.py', start_line: 3, end_line: 5 }, result: sliceRes })[0]
  assert.equal(isToolFileFactCurrent(sliceFact, root), true)
  await fs.writeFile(path.join(root, 'worker.py'), 'changed = 1\n', 'utf8')
  assert.equal(isToolFileFactCurrent(sliceFact, root), false)

  // Typed diagnostics, MoA edit_file class, input summary, renderer search counts, and file_outline non-recovery.
  assert.equal(resolveToolFailureDiagnostics({ toolName: 'read_file', isError: true, toolErrorCode: 'symbol_not_found', result: 'not found' }).failureReasonCode, 'symbol_not_found')
  assert.equal(resolveToolFailureDiagnostics({ toolName: 'read_file', isError: true, toolErrorCode: 'symbol_ambiguous', result: 'ambiguous' }).failureReasonCode, 'symbol_ambiguous')
  assert.equal(resolveToolFailureDiagnostics({ toolName: 'read_file', isError: true, toolErrorCode: 'invalid_input', result: 'invalid' }).failureStage, 'input_validation')
  assert.equal(resolveAgentToolClass('edit_file'), 'write')
  assert.deepEqual(agentToolInputSummary({ path: 'worker.py', symbol: 'WorkerPool', start_line: 1, end_line: 20, output_mode: 'count', context_lines: 3 }), {
    path: 'worker.py', symbol: 'WorkerPool', start_line: 1, end_line: 20, output_mode: 'count', context_lines: 3,
  })
  const failedEdit = {
    id: 'e1', toolKind: 'file_edit', toolName: 'edit_file', state: 'failed',
    failureClass: 'FILE_INSPECTION_REQUIRED', failureReasonCode: 'file_inspection_required',
    toolInput: { path: 'worker.py' }, identity: 'worker.py', pathKey: 'worker.py',
  }
  const outlineOnly = { id: 'o1', toolKind: 'file_outline', toolName: 'file_outline', state: 'succeeded', toolInput: { path: 'worker.py' }, identity: 'worker.py', pathKey: 'worker.py' }
  const okEdit = { id: 'e2', toolKind: 'file_edit', toolName: 'edit_file', state: 'succeeded', toolInput: { path: 'worker.py' }, identity: 'worker.py', pathKey: 'worker.py' }
  assert.equal(recoveredExecutionFailures([failedEdit, outlineOnly, okEdit]).has(failedEdit), false, 'file_outline does not satisfy FILE_INSPECTION_REQUIRED recovery')

  // file_outline has its own toolKind/verb/count; ranged & symbol reads show compact qualifiers;
  // colliding basenames (e.g. multiple index.ts) disambiguate with minimal parent folders.
  const { resolveCanonicalToolKind } = await import('../../src/renderer/store/chat/live-execution-store-activity.mjs')
  const { buildExecutionStreamItems } = await import('../../src/renderer/components/chat/live-execution-stream-items.mjs')
  const { formatToolClusterSummary } = await import('../../src/renderer/components/chat/live-execution-stream-clusters.mjs')
  const { summarizeExecutionActions } = await import('../../src/renderer/components/chat/execution-collapsed-summary.mjs')
  const { getDecisionTitle } = await import('../../src/renderer/components/tool-approval-decision-title.mjs')

  assert.equal(resolveCanonicalToolKind({ toolName: 'file_outline' }), 'file_outline')
  assert.equal(resolveCanonicalToolKind({ toolName: 'read_file' }), 'file_read')
  assert.equal(getDecisionTitle({ toolName: 'file_outline', t: (_k, opts) => opts.defaultValue }), 'Outline file')

  const turn = {
    turnId: 'u2-u3-turn',
    status: 'done',
    itemOrder: ['tool:o1', 'tool:r1', 'tool:r2', 'tool:r3', 'tool:i1', 'tool:i2'],
    sessionsById: {
      o1: { id: 'o1', toolKind: 'file_outline', toolName: 'file_outline', state: 'succeeded', inputDetail: 'src/rules.ts', toolInput: { path: 'src/rules.ts' } },
      r1: { id: 'r1', toolKind: 'file_read', toolName: 'read_file', state: 'succeeded', inputDetail: 'test/cli.test.ts', toolInput: { path: 'test/cli.test.ts', start_line: 1, end_line: 225 } },
      r2: { id: 'r2', toolKind: 'file_read', toolName: 'read_file', state: 'succeeded', inputDetail: 'test/cli.test.ts', toolInput: { path: 'test/cli.test.ts', start_line: 1, end_line: 130 } },
      r3: { id: 'r3', toolKind: 'file_read', toolName: 'read_file', state: 'succeeded', inputDetail: 'packages/core/src/event-store.ts', toolInput: { path: 'packages/core/src/event-store.ts', symbol: 'SqliteEventStore' }, detail: 'packages/core/src/event-store.ts (lines 12-68 of 200)\n12: export class SqliteEventStore' },
      i1: { id: 'i1', toolKind: 'file_read', toolName: 'read_file', state: 'succeeded', inputDetail: 'packages/core/src/index.ts', toolInput: { path: 'packages/core/src/index.ts' } },
      i2: { id: 'i2', toolKind: 'file_read', toolName: 'read_file', state: 'succeeded', inputDetail: 'packages/cli/src/index.ts', toolInput: { path: 'packages/cli/src/index.ts' } },
    },
    reasoningById: {},
  }
  const streamItems = buildExecutionStreamItems(turn, {}, { collapseSettled: false })
  const byId = Object.fromEntries(streamItems.map(item => [item.sessionId, item]))
  assert.equal(byId.o1.verb, 'Outlined')
  assert.equal(byId.o1.label, 'Outlined rules.ts')
  assert.equal(byId.r1.identity, 'cli.test.ts')
  assert.equal(byId.r1.identitySuffix, 'L1–225')
  assert.equal(byId.r1.targetLine, 1)
  assert.equal(byId.r1.label, 'Read cli.test.ts L1–225')
  assert.equal(byId.r2.identitySuffix, 'L1–130')
  assert.equal(byId.r3.identitySuffix, '· SqliteEventStore')
  assert.equal(byId.r3.targetLine, 12)
  assert.equal(byId.i1.identity, 'core/src/index.ts')
  assert.equal(byId.i2.identity, 'cli/src/index.ts')

  const clusterSummary = formatToolClusterSummary(streamItems)
  assert.equal(clusterSummary, 'Read 4 files, outlined 1 file', 'two ranged reads of cli.test.ts count once and file_outline is counted distinctly')

  const headerSummary = summarizeExecutionActions({ items: streamItems, t: (_k, opts) => opts.defaultValue })
  assert.match(headerSummary, /Outlined 1 file/)
  assert.match(headerSummary, /Read 4 files/)
})

test('a long Markdown plan in the working set names every section, late milestones included', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'addom-ws-markdown-'))
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await fs.mkdir(path.join(root, 'docs'), { recursive: true })
  const titles = Array.from({ length: 18 }, (_, i) => i >= 14
    ? `${i + 1}. Milestone ${i - 13} — server, web UI and the long verification checklist`
    : `${i + 1}. Section about part ${i + 1} of the architecture`)
  const doc = ['# Bosun architecture and milestones', '', 'Intro.', '',
    ...titles.flatMap(title => [`## ${title}`, '', ...Array.from({ length: 30 }, (_, j) => `Line ${j} of ${title}.`), ''])].join('\n')
  await fs.writeFile(path.join(root, 'docs', 'plan.md'), doc)
  await fs.writeFile(path.join(root, 'small.ts'), 'export function one() { return 1 }\n')

  const sources = [
    { eventId: 1, kind: 'tool_result', meta: { toolName: 'read_file', toolInput: { path: 'docs/plan.md', start_line: 400, end_line: 520 }, decision: 'approved', isError: false } },
    { eventId: 2, kind: 'tool_result', meta: { toolName: 'read_file', toolInput: { path: 'docs/plan.md', start_line: 1, end_line: 80 }, decision: 'approved', isError: false } },
    { eventId: 3, kind: 'tool_result', meta: { toolName: 'read_file', toolInput: { path: 'small.ts' }, decision: 'approved', isError: false } },
  ]
  const ws = await buildWorkingSetContext({ threadId: '', projectRoot: root, sources, headRequests: [], allowPlanOutline: false })
  const planLine = ws.text.split('\n').find(line => line.includes('`docs/plan.md`')) || ''
  for (let i = 1; i <= 18; i++) assert.match(planLine, new RegExp(`(?:^|, |: )${i}\\. `), `section ${i} is named`)
  assert.match(planLine, /18\. Milestone 4 — server, web UI and th… \[L\d+-\d+\]/, 'a long heading is clipped with an ellipsis and keeps its span')
  assert.doesNotMatch(planLine, /more$/, 'no section is dropped')
  assert.match(ws.text, /`small\.ts`.*fn one/, 'source files keep their own shorter line')
})
