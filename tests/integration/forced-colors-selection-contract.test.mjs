import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const read = (relPath) => fs.readFileSync(path.resolve(relPath), 'utf8')

test('forced colors keep selected tabs, toggles and current items visible', () => {
  const css = read('src/renderer/styles/forced-colors.css')
  const block = css.slice(css.indexOf('Selected states'))
  for (const selector of [
    "[aria-current]:not([aria-current='false'])",
    "[aria-selected='true']",
    "[aria-pressed='true']",
    "[role='radio'][aria-checked='true']",
  ]) {
    assert.ok(block.includes(selector), selector)
  }
  assert.match(block, /outline: 2px solid Highlight;/)
  assert.match(read('src/renderer/styles/globals.css'), /@import "\.\/forced-colors\.css";/)
})

test('main navigation marks the open panel as the current page', () => {
  const source = read('src/renderer/components/TitleBar.jsx')
  assert.match(source, /aria-current=\{active \? 'page' : undefined\}/)
  assert.match(source, /function PageButton[\s\S]*type="button"/)
})
