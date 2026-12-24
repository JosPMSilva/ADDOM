import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { formatNumber } from '../../src/renderer/i18n/formatters.mjs'

test('contrast badges format the ratio for the interface language', () => {
  const source = fs.readFileSync(path.resolve('src/renderer/components/settings/SettingsCustomColorsBlock.jsx'), 'utf8')
  assert.match(source, /const value = formatNumber\(ratio, \{ minimumFractionDigits: 1, maximumFractionDigits: 1 \}\)/)
  assert.doesNotMatch(source, /ratio\.toFixed\(/)
  assert.equal(formatNumber(12.63, { locale: 'pt-BR', minimumFractionDigits: 1, maximumFractionDigits: 1 }), '12,6')
  assert.equal(formatNumber(4.5, { locale: 'en', minimumFractionDigits: 1, maximumFractionDigits: 1 }), '4.5')
})
