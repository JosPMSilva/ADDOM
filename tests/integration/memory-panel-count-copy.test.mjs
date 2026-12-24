import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

// The Memory header counts read "5 events", never "Events 5" (which reads as event number 5).
test('memory history counts put the number first and use real plural forms', () => {
  const expected = {
    en: ['1 event', '5 events'],
    'pt-BR': ['1 evento', '5 eventos'],
    de: ['1 Ereignis', '5 Ereignisse'],
    fr: ['1 événement', '5 événements'],
    it: ['1 evento', '5 eventi'],
    pl: ['1 zdarzenie', '5 zdarzeń'],
    uk: ['1 подія', '5 подій'],
    tr: ['1 olay', '5 olay'],
  }
  for (const [locale, [one, five]] of Object.entries(expected)) {
    const t = createRendererTranslator({ locale })
    assert.equal(t('core:memoryPanel.visibleCount.eventOne', { count: 1 }), one, locale)
    assert.equal(t('core:memoryPanel.visibleCount.eventOther', { count: 5 }), five, locale)
  }
  assert.equal(createRendererTranslator({ locale: 'pl' })('core:memoryPanel.visibleCount.eventOther', { count: 3 }), '3 zdarzenia')
  assert.equal(createRendererTranslator({ locale: 'uk' })('core:memoryPanel.visibleCount.eventOther', { count: 3 }), '3 події')
})
