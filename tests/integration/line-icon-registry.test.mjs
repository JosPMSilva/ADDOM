import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'
import {
  ICON_CONCEPT_ALIASES,
  ICON_STROKE_WIDTH,
  LINE_ICON_PATHS,
  resolveLineIcon,
} from '../../src/renderer/components/ui/icon-registry.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const readSource = (relativePath) => fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8')

let Icon = null

before(async () => {
  Icon = (await ssrLoadRendererModule('/components/ui/Icon.jsx')).default
})

after(async () => {
  await closeViteSsrLoader()
})

const render = (props) => renderToStaticMarkup(React.createElement(Icon, props))

test('line icons draw at the 2px stroke their libraries are designed at and carry no stroke or fill of their own', () => {
  assert.equal(ICON_STROKE_WIDTH, 2)
  for (const [key, markup] of Object.entries(LINE_ICON_PATHS)) {
    assert.match(key, /^(lucide|tabler|addom):[a-z0-9-]+$/)
    assert.match(markup, /^<(path|line|polyline|polygon|rect|circle|ellipse)\b/)
    assert.doesNotMatch(markup, /stroke-width|fill=|stroke=|<script|on[a-z]+=/i, key)
  }
})

test('every concept alias points at a line icon in the registry', () => {
  for (const [name, key] of Object.entries(ICON_CONCEPT_ALIASES)) {
    assert.ok(Object.hasOwn(LINE_ICON_PATHS, key), `${name} -> ${key}`)
    assert.equal(resolveLineIcon(name), key)
  }
  assert.equal(resolveLineIcon('lucide:text-wrap'), 'lucide:text-wrap')
  assert.equal(resolveLineIcon('trash'), 'lucide:trash')
  assert.equal(resolveLineIcon('not-an-icon'), null)
  assert.equal(resolveLineIcon('lucide:missing'), null)
  assert.equal(resolveLineIcon(''), null)
})

test('the Changes icon is drawn from straight horizontal and vertical strokes only', () => {
  assert.equal(resolveLineIcon('plus-minus'), 'addom:changes')
  const segments = [...LINE_ICON_PATHS['addom:changes'].matchAll(/d="M([\d.]+) ([\d.]+)([hv])([\d.-]+)"/g)]
  assert.equal(segments.length, 4)
  assert.deepEqual(segments.map((m) => m[3]).sort(), ['h', 'h', 'h', 'v'])
})

test('Icon draws every name as a 1em line SVG and nothing for an unknown name', () => {
  const line = render({ name: 'x', size: 14, className: 'text-text-muted' })
  assert.match(line, /^<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2"/)
  assert.match(line, /class="addom-line-icon text-text-muted"/)
  assert.match(line, /data-icon="x"/)
  assert.match(line, /aria-hidden="true"/)
  assert.match(line, /font-size:14px/)
  assert.ok(line.includes(LINE_ICON_PATHS['lucide:x']))

  assert.equal(render({ name: 'not-an-icon' }), '')
  assert.equal(render({ name: '' }), '')
})

test('converted surfaces no longer draw their own icon SVGs', () => {
  for (const file of [
    'src/renderer/components/ApprovalAttentionNotifier.jsx',
    'src/renderer/components/AppSecondInstanceNotice.jsx',
    'src/renderer/components/agents/AgentConversationView.jsx',
    'src/renderer/components/agents/AgentNavigatorPanel.jsx',
    'src/renderer/components/agents/AgentNavigatorRow.jsx',
    'src/renderer/components/chat/AttachedImagePreview.jsx',
    'src/renderer/components/chat/ChatPanelHeaderBar.jsx',
    'src/renderer/components/chat/PermissionModeToggle.jsx',
    'src/renderer/components/chat/WriteConflictCard.jsx',
    'src/renderer/components/chat/ChatComposerControlRailView.jsx',
    'src/renderer/components/chat/chat-composer-icons.jsx',
    'src/renderer/components/terminal/TerminalSearchBar.jsx',
  ]) {
    assert.doesNotMatch(readSource(file), /<svg\b/, file)
  }
})

// Literal names in an Icon's name prop; strings compared with === are conditions, not names.
test('every icon name written in the renderer resolves to a line icon', () => {
  const files = fs.readdirSync(path.join(REPO_ROOT, 'src/renderer'), { recursive: true })
    .filter((file) => /\.jsx$/.test(file) && !String(file).includes('node_modules'))
  const unresolved = []
  let checked = 0
  for (const file of files) {
    const source = readSource(path.join('src/renderer', file))
    for (const match of source.matchAll(/<Icon\b[^>]*?\bname=(?:"([^"]+)"|\{([^}]+)\})/g)) {
      const names = match[1] ? [match[1]] : [...match[2].matchAll(/(?<![!=]==\s*)'([a-z][a-z0-9:-]*)'/g)].map((m) => m[1])
      checked += names.length
      for (const name of names) if (!resolveLineIcon(name)) unresolved.push(`${file}: ${name}`)
    }
  }
  assert.ok(checked > 100, `only ${checked} icon names found`)
  assert.deepEqual(unresolved, [])
})
