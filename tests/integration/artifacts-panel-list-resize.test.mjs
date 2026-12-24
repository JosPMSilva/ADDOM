import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { after, before, beforeEach, test } from 'node:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let widthModule = null
const store = new Map()
const listeners = new Map()

before(async () => {
  globalThis.localStorage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)) },
  }
  globalThis.window = {
    addEventListener: (type, handler) => listeners.set(type, handler),
    removeEventListener: (type, handler) => { if (listeners.get(type) === handler) listeners.delete(type) },
  }
  globalThis.document = { body: { style: {} } }
  widthModule = await ssrLoadRendererModule('/components/artifacts/use-artifact-list-width.mjs')
})

after(async () => {
  delete globalThis.localStorage
  delete globalThis.window
  delete globalThis.document
  await closeViteSsrLoader()
})

beforeEach(() => { store.clear(); listeners.clear() })

// The hook as the panel holds it, rendered once so its handlers can be driven directly.
function mountList() {
  let hook = null
  function Probe() {
    hook = widthModule.useArtifactListWidth()
    return React.createElement('div', { ref: hook.listRef, style: { width: hook.width } })
  }
  const html = renderToStaticMarkup(React.createElement(Probe))
  return { hook, html }
}

const saved = () => store.get('addom.artifacts.fileList.width')

test('the artifacts file list opens at its last width, kept within its bounds', () => {
  assert.match(mountList().html, /width:224px/)
  store.set('addom.artifacts.fileList.width', '360')
  assert.match(mountList().html, /width:360px/)
  store.set('addom.artifacts.fileList.width', '9000')
  assert.match(mountList().html, new RegExp(`width:${widthModule.ARTIFACT_LIST_MAX_WIDTH}px`))
  store.set('addom.artifacts.fileList.width', 'wide')
  assert.match(mountList().html, /width:224px/)
})

test('dragging the border previews the width on the list and keeps where the drag ends', () => {
  const { hook } = mountList()
  const element = { style: {} }
  hook.listRef.current = element
  hook.handlePointerDown({ clientX: 500 })
  assert.equal(globalThis.document.body.style.cursor, 'col-resize')
  listeners.get('pointermove')({ clientX: 620 })
  assert.equal(element.style.width, '344px')
  assert.equal(saved(), undefined, 'a drag in progress is not remembered')
  listeners.get('pointermove')({ clientX: 100 })
  assert.equal(element.style.width, `${widthModule.ARTIFACT_LIST_MIN_WIDTH}px`)
  listeners.get('pointerup')()
  assert.equal(saved(), String(widthModule.ARTIFACT_LIST_MIN_WIDTH))
  assert.equal(globalThis.document.body.style.cursor, '')
  assert.equal(listeners.size, 0, 'the drag removes its window listeners')
})

test('the border moves from the keyboard like a window splitter', () => {
  const press = key => {
    let prevented = false
    mountList().hook.handleKeyDown({ key, preventDefault: () => { prevented = true } })
    return prevented
  }
  assert.equal(press('ArrowRight'), true)
  assert.equal(saved(), '240')
  assert.equal(press('ArrowLeft'), true)
  assert.equal(saved(), '224', 'each press starts from the remembered width')
  press('End')
  assert.equal(saved(), String(widthModule.ARTIFACT_LIST_MAX_WIDTH))
  press('Home')
  assert.equal(saved(), String(widthModule.ARTIFACT_LIST_MIN_WIDTH))
  assert.equal(press('Enter'), false)
})

test('the artifacts panel puts a labelled, focusable splitter on the file list border', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/ArtifactsPanel.jsx'), 'utf8')
  assert.match(source, /ref=\{listWidth\.listRef\} style=\{\{ width: listWidth\.width \}\}/)
  assert.doesNotMatch(source, /w-56 shrink-0/)
  const splitter = source.match(/role="separator"[\s\S]*?\/>/)?.[0] || ''
  assert.match(splitter, /tabIndex=\{0\}/)
  assert.match(splitter, /aria-orientation="vertical"/)
  assert.match(splitter, /aria-valuenow=\{listWidth\.width\}/)
  assert.match(splitter, /onPointerDown=\{listWidth\.handlePointerDown\}/)
  assert.match(splitter, /onKeyDown=\{listWidth\.handleKeyDown\}/)
  assert.match(splitter, /aria-label=\{t\('artifacts\.resizeFileList'/)
  for (const locale of fs.readdirSync('src/renderer/i18n/locales')) {
    const json = JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/${locale}/core.json`, 'utf8'))
    assert.ok(String(json.artifacts.resizeFileList || '').trim(), `${locale} names the splitter`)
  }
})
