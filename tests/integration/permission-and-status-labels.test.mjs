import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

test('permission fallbacks and status badges describe their actual behavior', () => {
  const source = fs.readFileSync('src/renderer/components/chat/PermissionModeToggle.jsx', 'utf8')
  assert.doesNotMatch(source, /Host commands and file changes without approval|Act inside workspace guardrails/)
  const t = createRendererTranslator({ locale: 'en' })
  assert.equal(t('core:liveUi.hostFallback'), 'Execution on this computer')
  assert.match(t('core:chat.permissionMode.helpers.autonomy'), /first network or install use.*session/)
})
