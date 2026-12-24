import test from 'node:test'
import assert from 'node:assert/strict'
import { buildExecutionStreamItems } from '../../src/renderer/components/chat/live-execution-stream-items.mjs'
import { resolveShortToolIdentity } from '../../src/renderer/components/chat/live-execution-stream-labels.mjs'
import { formatCountPart } from '../../src/renderer/components/chat/live-execution-stream-clusters.mjs'
import { resolveCanonicalToolKind } from '../../src/renderer/store/chat/live-execution-store-activity.mjs'
import { openDocumentCompanionInStore } from '../../src/renderer/store/app-store-companion-helpers.mjs'

const toolLabel = (tool) => buildExecutionStreamItems({ itemOrder: ['tool:t'], sessionsById: { t: { id: 't', ...tool } } }).find((item) => item.kind === 'tool')?.label

test('a stopped background command says so, without its internal id', () => {
  const stop = { toolKind: 'command', toolName: 'stop_background_command', inputDetail: 'esbuild · :4173 (bg-1797899935081-12)' }
  assert.equal(toolLabel({ ...stop, state: 'succeeded' }), 'Stopped background command · esbuild · :4173')
  assert.equal(toolLabel({ ...stop, state: 'running' }), 'Stopping background command · esbuild · :4173')
})

test('a search pattern that matches every file names nothing', () => {
  assert.equal(resolveShortToolIdentity('search', 'pattern: *'), '')
  assert.equal(resolveShortToolIdentity('search', '**/*'), '')
  assert.equal(resolveShortToolIdentity('search', '**/*.ts'), '**/*.ts')
})

test('a web search is not shown as a fetched page', () => {
  assert.equal(resolveCanonicalToolKind({ toolName: 'web_search' }), 'web_search')
  assert.equal(resolveCanonicalToolKind({ toolName: 'fetch_page' }), 'web')
  assert.equal(toolLabel({ toolKind: 'web_search', toolName: 'web_search', state: 'succeeded', inputDetail: 'Mizar double star' }), 'Searched the web for Mizar double star')
  assert.equal(formatCountPart('web_search', 3), 'Searched the web 3 times')
})

test('a plan that opens by itself leaves the screen the user is on', async (t) => {
  const previous = globalThis.window
  t.after(() => { globalThis.window = previous })
  globalThis.window = { addom: { documents: { readManagedPlan: async () => ({ ok: true, name: 'Plan', content: '# Plan' }) } } }
  const open = async (extra) => {
    let patch = null
    await openDocumentCompanionInStore({ sourceKind: 'managed_plan', projectRoot: 'project', threadId: 't1', planId: `p${Boolean(extra.background)}`, ...extra },
      { set: (update) => { patch = update({}) }, readDock: () => ({ views: [], activeKey: '', areaKeys: {} }), writeDock: () => ({ docked: true }) })
    return patch
  }
  assert.deepEqual(await open({ background: true }), { docked: true })
  assert.deepEqual(await open({}), { activePanel: 'chat', docked: true })
})
