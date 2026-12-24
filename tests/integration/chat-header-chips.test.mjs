import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const read = (file) => fs.readFileSync(path.resolve(file), 'utf8')

test('the header Git card and panel toggle are borderless pills', () => {
  const pill = read('src/renderer/components/chat/chat-header-pill.mjs')
  assert.match(pill, /HEADER_PILL = 'flex h-6 items-center rounded-\[7px\]/)
  const header = read('src/renderer/components/chat/ChatPanelHeaderBar.jsx')
  for (const ui of ['git-companion-toggle', 'chat-companion-panel-toggle']) {
    assert.match(header, new RegExp(`data-ui="${ui}"[\\s\\S]*?HEADER_PILL,`))
  }
  assert.doesNotMatch(header, /h-7 w-7 shrink-0 items-center justify-center rounded-md border border-surface-border outline-none/)
})

test('the permission mode sits in its own chip in the header, and keeps its bordered look elsewhere', () => {
  const toggle = read('src/renderer/components/chat/PermissionModeToggle.jsx')
  assert.match(toggle, /compact \? 'relative flex h-8 items-center px-\[3px\]' : 'relative'/)
  assert.match(toggle, /\$\{HEADER_PILL\} shrink-0 gap-1\.5 whitespace-nowrap pr-1\.5/)
})

test('the panel toggle sits last in the header: hiding keeps every tab, and with no tabs it opens the launcher', () => {
  const header = read('src/renderer/components/chat/ChatPanelHeaderBar.jsx')
  const toggle = header.indexOf('data-ui="chat-companion-panel-toggle"')
  assert.ok(toggle > header.indexOf('data-ui="git-companion-toggle"'))
  assert.match(header, /onClick=\{\(\) => useAppStore\.getState\(\)\.toggleChatCompanionPanel\(\)\}/)
  // The mirror of the project list's panel-left toggle.
  assert.match(header, /<Icon name="lucide:panel-right" size=\{14\} \/>/)
  const store = read('src/renderer/store/useAppStore.js')
  // The hidden focus is remembered so showing returns to it.
  assert.match(store, /chatCompanionHiddenFocus: state\.activeChatCompanion \|\| state\.chatCompanionHiddenFocus,/)
  assert.match(store, /showChatCompanionDock\(dock, state\.chatCompanionHiddenFocus\)/)
  assert.match(store, /return \{ activePanel: 'chat', chatCompanionEmptyOpen: true \}/)
})

// An untracked node_modules showed as +122276 in the header.
test('the header Git pill groups its line counts by the UI locale, in view and in its accessible text', async () => {
  const { formatGitLineCounts } = await import('../../src/renderer/components/chat/git-header-counts.mjs')
  assert.deepEqual(formatGitLineCounts({ added: 122276, removed: 1048 }, 'en'), { added: 122276, removed: 1048, addedText: '122,276', removedText: '1,048' })
  assert.equal(formatGitLineCounts({ added: 122276 }, 'de').addedText, '122.276')
  assert.deepEqual(formatGitLineCounts({ added: 'x', removed: null }, 'en'), { added: 0, removed: 0, addedText: '0', removedText: '0' })
  const bar = read('src/renderer/components/chat/ChatPanelHeaderBar.jsx')
  assert.match(bar, /const \{ t, locale \} = useRendererTranslation\(\['core'\]\)/)
  assert.match(bar, /added: counts\.addedText,\s*removed: counts\.removedText,/)
  assert.match(bar, /\+\{counts\.addedText\}/)
  assert.match(bar, /-\{counts\.removedText\}/)
})
