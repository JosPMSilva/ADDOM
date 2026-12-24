import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRendererTranslator, RENDERER_I18N_RESOURCES } from '../../src/renderer/i18n/index.mjs'

test('Vietnamese settings, approval and terminal copy renders localized interpolation', () => {
  const t = createRendererTranslator({ locale: 'vi' })
  assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), 'Thư mục làm việc: /project')
  assert.equal(t('core:terminal.viewport.pasteConfirm.message', { count: 12 }),
    'Dán 12 dòng vào thiết bị đầu cuối? Thao tác này có thể chạy nhiều lệnh cùng lúc.')
  assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count: 2 }),
    'Đính kèm 2 tệp đã tải lên vào kiến thức dự án.')
})

test('Vietnamese old English variants are localized and retain tool markers', () => {
  const t = createRendererTranslator({ locale: 'vi' })
  const raw = RENDERER_I18N_RESOURCES.vi.settings.blocks.commandSafety.description
  assert.deepEqual(raw.match(/\[\[canon:[a-z_]+\]\]/g), [
    '[[canon:ask]]', '[[canon:autonomy]]', '[[canon:full_access]]',
  ])
  assert.doesNotMatch(t('settings:alerts.executionModeSaveFailed.message'), /could not persist/)
})
