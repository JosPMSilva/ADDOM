import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const source = fs.readFileSync(path.resolve('src/renderer/components/chat/ComposerAgentQuickMenu.jsx'), 'utf8')

test('each agent role shows its provider and model before it is picked', () => {
  assert.match(source, /function RoleRoute\(\{ role, t \}\)/)
  // A role's own effort joins the route only when one is set.
  assert.match(source, /\[role\.providerName, role\.modelLabel, effort\]\.filter\(Boolean\)\.join\(' · '\)/)
  assert.equal(source.match(/<RoleRoute role=\{role\} t=\{t\} \/>/g)?.length, 2)
  assert.doesNotMatch(source, /className="sr-only">\{detailText\}/)
})

test('four roles with their routes fit without scrolling', () => {
  assert.match(source, /grid max-h-64 min-h-0 shrink grid-cols-1/)
})

test('the menu fits the space above the composer and names roles without their IDs', () => {
  assert.match(source, /closest\('\[data-ui="chat-panel-content-layer"\]'\)/)
  assert.match(source, /style=\{\{ \.\.\.menuInlineFit, \.\.\.\(maxHeight > 0 \? \{ maxHeight: `\$\{maxHeight\}px` \} : \{\}\) \}\}/)
  assert.doesNotMatch(source, /role\.id\}\)/)
  const view = fs.readFileSync(path.resolve('src/renderer/components/chat/ChatPanelView.jsx'), 'utf8')
  assert.match(view, /absolute inset-x-0 bottom-3 z-10 [^"]*"[\s\S]{0,1200}data-ui="chat-jump-to-latest"/)
})
