import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8')

test('hidden project controls take no width until the row is hovered or focused', () => {
  const source = read('src/renderer/components/workspace/WorkspaceProjectTree.jsx')
  assert.match(source, /menuOpen \? '' : 'md:w-0 md:overflow-hidden md:group-hover\/project:w-auto md:group-data-\[focus-visible=true\]\/project:w-auto'/)
  assert.match(source, /data-focus-visible=\{rowFocusVisible \? 'true' : undefined\}/)
  assert.match(source, /data-ui="project-entry-controls"/)
})

test('a hidden thread actions button takes no width but stays reachable by keyboard', () => {
  const source = read('src/renderer/components/workspace/WorkspaceThreadRow.jsx')
  assert.match(source, /'opacity-0 group-hover\/thread:opacity-100 md:mr-0 md:w-0 md:overflow-hidden[^']*md:group-hover\/thread:w-6[^']*md:focus-visible:w-6'/)
  // Hiding with display:none would drop it from the Tab order.
  assert.doesNotMatch(source, /group-hover\/thread:(?:flex|block)|\bmd:hidden\b/)
})

test('revealing the remaining chats moves focus to the first one shown', () => {
  const source = read('src/renderer/components/workspace/WorkspaceProjectTree.jsx')
  assert.match(source, /revealFocusIndexRef\.current = searchedThreads\.findIndex\(\(thread\) => !visibility\.visible\.includes\(thread\)\)\s*onRevealAllThreads\(project\.id\)/)
  assert.match(source, /querySelectorAll\('\[data-ui="project-entry-thread-row"\] > button:first-child'\)\[index\]\?\.focus\(\)/)
  assert.match(source, /<div id=\{regionId\} className="[^"]*" ref=\{regionRef\}>/)
})

test('the reveal button names only the count, with the action in its tooltip', () => {
  const source = read('src/renderer/components/workspace/WorkspaceProjectTree.jsx')
  assert.match(source, /title=\{t\('core:threadDrawer\.loadMoreTitle'/)
  assert.match(source, /defaultValue: '\{\{count\}\} more', count: visibility\.remaining/)
  for (const locale of fs.readdirSync(path.resolve('src/renderer/i18n/locales'))) {
    const drawer = JSON.parse(read(`src/renderer/i18n/locales/${locale}/core.json`)).threadDrawer
    assert.match(drawer.loadMore, /\{\{count\}\}/, locale)
    // "hidden" read as if the chats were hidden on purpose.
    assert.doesNotMatch(drawer.loadMore, /\(|threads|hidden|ocult/i, locale)
    assert.ok(drawer.loadMoreTitle, locale)
  }
})
