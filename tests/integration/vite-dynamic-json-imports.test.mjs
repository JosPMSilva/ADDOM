import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, test } from 'node:test'

import { closeViteSsrLoader, getViteSsrTestServer } from '../helpers/vite-ssr-loader.mjs'
import { stripDynamicJsonImportAttributes } from '../../scripts/lib/vite-dynamic-json-imports.mjs'

after(async () => { await closeViteSsrLoader() })

test('the dev server sends the browser each lazy locale without the JSON attribute it serves as JavaScript', async () => {
  const server = await getViteSsrTestServer()
  const served = (await server.transformRequest('/i18n/index.mjs')).code
  const loaders = [...served.matchAll(/import\("\/i18n\/locales\/([^/]+)\/(core|settings)\.json\?import"([^)]*)\)/g)]
  assert.equal(loaders.length, 30, 'fifteen lazy locales, two namespaces each')
  for (const [call, locale, , options] of loaders) {
    assert.equal(options.trim(), '', `${locale}: ${call}`)
  }
  // The source keeps the attribute: Node imports the same files and requires it.
  const source = fs.readFileSync('src/renderer/i18n/index.mjs', 'utf8')
  assert.equal(source.match(/import\('\.\/locales\/[^']+\.json', \{ with: \{ type: 'json' \} \}\)/g)?.length, 30)
})

test('only a dynamic JSON import loses its attribute, and nothing in the module moves', () => {
  const code = [
    "import core from './en/core.json' with { type: 'json' }",
    "const a = () => import('./es/core.json', { with: { type: 'json' } })",
    'const b = () => import("./fr/settings.json",{with:{type:"json"}})',
    "const c = () => import('./module.mjs', { with: { type: 'json' } })",
    "const d = () => import('./data.json', { with: { type: 'css' } })",
  ].join('\n')
  const next = stripDynamicJsonImportAttributes(code)
  assert.equal(next.length, code.length)
  assert.deepEqual(next.split('\n').map(line => line.length), code.split('\n').map(line => line.length))
  const lines = next.split('\n')
  assert.equal(lines[0], code.split('\n')[0], 'a static import is the dev server\'s own to handle')
  assert.match(lines[1], /^const a = \(\) => import\('\.\/es\/core\.json' +\)$/)
  assert.match(lines[2], /^const b = \(\) => import\("\.\/fr\/settings\.json" +\)$/)
  assert.equal(lines[3], code.split('\n')[3], 'a module that is not JSON keeps its options')
  assert.equal(lines[4], code.split('\n')[4], 'another attribute type is left for the browser to reject')
  assert.equal(stripDynamicJsonImportAttributes("import('./x.mjs')"), null)
})
