import test from 'node:test'
import assert from 'node:assert/strict'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let actions = null
test.before(async () => {
  actions = await ssrLoadRendererModule('/components/chat/file-open-actions.mjs')
})
test.after(async () => {
  await closeViteSsrLoader()
})

const t = (_key, options) => options.defaultValue
const ids = (items) => items.map((item) => (typeof item === 'string' ? '|' : item.id)).join(' ')

test('a file opens first the way its type reads best, then shows where it lives', () => {
  assert.equal(ids(actions.buildFileOpenItems({ filePath: 'site/index.html', t, artifacts: true })), 'browser system-browser editor | folder copy artifacts')
  assert.equal(ids(actions.buildFileOpenItems({ filePath: 'logo.SVG', t })), 'browser system-browser editor | folder copy')
  assert.equal(ids(actions.buildFileOpenItems({ filePath: 'README.md', t, document: true })), 'document editor | folder copy')
  // Without a document viewer target a Markdown file is plain text in the editor.
  assert.equal(ids(actions.buildFileOpenItems({ filePath: 'README.md', t })), 'editor | folder copy')
  assert.equal(ids(actions.buildFileOpenItems({ filePath: 'src/app.ts', t })), 'editor | folder copy')
  // Every action carries an icon from the shared set, so both menus line up.
  for (const item of actions.buildFileOpenItems({ filePath: 'a.html', t, artifacts: true })) {
    if (typeof item !== 'string') assert.ok(item.icon && item.label, item.id)
  }
})

test('a project path joins its folder with the folder’s own separator', () => {
  assert.equal(actions.projectAbsolutePath('C:\\work\\site', 'pages/a.html'), 'C:\\work\\site\\pages\\a.html')
  assert.equal(actions.projectAbsolutePath('/home/me/site/', './a.html'), '/home/me/site/a.html')
  assert.equal(actions.projectAbsolutePath('C:\\work', 'D:\\other\\a.html'), 'D:\\other\\a.html')
  assert.equal(actions.projectAbsolutePath('', 'a.html'), '')
})
