import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (file) => fs.readFileSync(new URL(`../../src/main/${file}`, import.meta.url), 'utf8')

test('the packaged Chromium log goes to the active profile, set after the userData override', () => {
  const entry = read('main-entry.mjs')
  const profile = read('startup-profile.mjs')
  const index = read('index.mjs')
  // The entry settles the profile folder before index.mjs, which reads it, is imported.
  const override = entry.indexOf('applyStartupUserData(app, profile)')
  const importIndex = entry.indexOf("import('./index.mjs')")
  assert.ok(override > 0 && importIndex > override)
  assert.ok(profile.includes("if (explicitUserDataPath) app.setPath('userData', path.resolve(explicitUserDataPath))"))
  assert.ok(index.includes("appendSwitch('log-file', path.join(app.getPath('userData'), 'chromium.log'))"))
})
