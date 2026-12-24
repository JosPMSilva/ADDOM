import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRendererTranslator, RENDERER_I18N_RESOURCES } from '../../src/renderer/i18n/index.mjs'

const cases = {
  id: {
    directory: 'Direktori kerja: /project',
    attach: 'Lampirkan 2 berkas yang diunggah ke pengetahuan proyek.',
    paste: 'Tempel 12 baris ke terminal? Ini dapat menjalankan beberapa perintah sekaligus.',
  },
  pl: {
    directory: 'Katalog roboczy: /project',
    attach: 'Dołącz przesłane pliki (2) do wiedzy projektu.',
    paste: 'Wkleić wiersze (12) do terminala? Może to uruchomić wiele poleceń jednocześnie.',
  },
  tr: {
    directory: 'Çalışma dizini: /project',
    attach: 'Yüklenen 2 dosyayı proje bilgisine ekle.',
    paste: 'Terminale 12 satır yapıştırılsın mı? Bu işlem birden fazla komutu aynı anda çalıştırabilir.',
  },
}

for (const [locale, expected] of Object.entries(cases)) {
  test(`${locale} settings and approval instructions render localized interpolated prose`, () => {
    const t = createRendererTranslator({ locale })
    assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), expected.directory)
    assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count: 2 }), expected.attach)
    assert.equal(t('core:terminal.viewport.pasteConfirm.message', { count: 12 }), expected.paste)
  })

  test(`${locale} command safety copy keeps its canonical markers`, () => {
    const t = createRendererTranslator({ locale })
    const safety = t('settings:blocks.commandSafety.description')
    const rawSafety = RENDERER_I18N_RESOURCES[locale].settings.blocks.commandSafety.description
    assert.deepEqual(rawSafety.match(/\[\[canon:[a-z_]+\]\]/g), [
      '[[canon:ask]]', '[[canon:autonomy]]', '[[canon:full_access]]',
    ])
    assert.doesNotMatch(safety, /Hard guardrails|access modes/)
    assert.doesNotMatch(t('core:chat.composer.placeholder.selectThread'), /Select or create a conversation/)
  })
}
