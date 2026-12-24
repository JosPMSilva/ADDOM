import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('TitleBar keeps drag region on layout wrappers and limits no-drag to interactive controls', () => {
  const source = fs.readFileSync(
    path.resolve('src/renderer/components/TitleBar.jsx'),
    'utf8',
  )

  assert.match(source, /className="titlebar-drag [^"]*"/)
  assert.match(source, /<TitleBarButton onClick=\{minimize\} label=\{t\('core:uiLabels.minimize'\)\}>/)
  assert.match(source, /<MaximizeControl maximized=\{maximized\} onClick=\{maximize\} t=\{t\} \/>/)
  assert.match(source, /<TitleBarButton onClick=\{onClick\} label=\{t\('core:uiLabels.maximize'\)\}>/)
  assert.match(source, /<TitleBarButton onClick=\{onClick\} label=\{t\('core:uiLabels.restore'\)\}>/)
  assert.match(source, /<TitleBarButton onClick=\{close\} label=\{t\('core:uiLabels.close'\)\} danger>/)
  assert.match(source, /'titlebar-no-drag flex items-center justify-center w-\[46px\] self-stretch'/)

  assert.doesNotMatch(source, /className="titlebar-no-drag flex items-center gap-2 min-w-0"/)
  assert.doesNotMatch(source, /className="titlebar-no-drag col-span-2 sm:col-span-1 sm:col-start-2 flex items-center min-w-0"/)
  assert.doesNotMatch(source, /className="titlebar-no-drag row-start-1 col-start-2 sm:col-start-3 flex items-center gap-1 justify-self-end"/)
})

test('TitleBar maximize and restore glyphs match the two-pixel window control weight', () => {
  const source = fs.readFileSync(
    path.resolve('src/renderer/components/TitleBar.jsx'),
    'utf8',
  )

  assert.match(source, /WindowControlGlyph path="M2 2h8v8H2z"/)
  assert.match(source, /WindowControlGlyph path="M2 5h5v5H2zM5 5V2h5v5H7"/)
  assert.match(source, /strokeWidth="2"/)
})
