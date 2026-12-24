import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
import {
  formatAutomaticCompactionTitle,
  formatCompactionDetail,
  formatContextCompactedLabel,
  formatStepsSummarized,
} from '../../src/renderer/components/chat/compaction-copy.mjs'

const DETAIL_KEYS = ['localSummary']

test('compaction notices keep their English wording', () => {
  const t = createRendererTranslator({ locale: 'en' })
  assert.equal(formatAutomaticCompactionTitle(t), 'Context automatically compacted')
  assert.equal(formatContextCompactedLabel(12, t), 'Context compacted (12 earlier steps summarized)')
  assert.equal(formatContextCompactedLabel(1, t), 'Context compacted (1 earlier step summarized)')
  assert.equal(formatCompactionDetail('localSummary', t), 'Local continuity summary')
  assert.equal(formatStepsSummarized(4, t), '4 steps summarized')
  assert.equal(formatStepsSummarized(1, t), '1 step summarized')
})

test('compaction notices are translated in pt-BR', () => {
  const t = createRendererTranslator({ locale: 'pt-BR' })
  assert.equal(formatAutomaticCompactionTitle(t), 'Contexto compactado automaticamente')
  assert.equal(formatContextCompactedLabel(12, t), 'Contexto compactado (12 etapas anteriores resumidas)')
  assert.equal(formatCompactionDetail('localSummary', t), 'Resumo de continuidade local')
  assert.equal(formatStepsSummarized(4, t), '4 etapas resumidas')
})

test('every compaction label and detail key resolves in every locale', () => {
  for (const locale of ['en', 'de', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-BR', 'tr', 'uk', 'vi', 'zh-CN']) {
    const t = createRendererTranslator({ locale })
    const texts = [
      formatAutomaticCompactionTitle(t),
      formatContextCompactedLabel(5, t),
      formatContextCompactedLabel(1, t),
      formatStepsSummarized(5, t),
      formatStepsSummarized(1, t),
      ...DETAIL_KEYS.map((key) => formatCompactionDetail(key, t)),
    ]
    for (const text of texts) {
      assert.ok(text && !text.startsWith('core:') && !text.includes('executionStream.'), `${locale}: ${text}`)
      assert.ok(!text.includes('{{'), `${locale}: unfilled placeholder in ${text}`)
    }
  }
})
