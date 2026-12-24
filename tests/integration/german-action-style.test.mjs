import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

function flatten(data, prefix = '') {
  return Object.entries(data).flatMap(([key, value]) => typeof value === 'string' ? [[prefix + key, value]] : flatten(value, prefix + key + '.'))
}

test('German action labels use concise action forms and localized workspace prose', () => {
  const failures = []
  for (const namespace of ['core', 'settings']) {
    const data = JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/de/${namespace}.json`, 'utf8'))
    for (const [key, value] of flatten(data)) {
      const action = /(?:Title|AriaLabel|\.title|\.retry|\.resize|\.exportJson|\.cleanupAction|\.clickToEnable|\.clickToDisable|\.openBrowserAgain|\.confirm|\.getKeyTitle|\.checkForUpdates|\.download|\.injectMemory|\.injectArtifacts|\.tryAgain|\.viewChanges|\.images|\.selectSession|\.browseSessions|\.closeBrowser|\.switchToExecute)$/.test(key)
      if (action && /\bSie\b/.test(value) && !key.startsWith('chat.providerTerms.')) failures.push(`${namespace}:${key}`)
      const prose = value.replace(/\{\{[^}]+\}\}|\[\[canon:[^\]]+\]\]|`[^`]*`/g, '')
      if (/\bworkspace\b/i.test(prose)) failures.push(`${namespace}:${key}: workspace`)
    }
  }
  assert.deepEqual(failures, [])
})
