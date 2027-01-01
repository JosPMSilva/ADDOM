import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve('src/renderer/i18n/locales')
const read = (locale, namespace) => JSON.parse(fs.readFileSync(path.join(root, locale, `${namespace}.json`), 'utf8'))

function flatten(tree, prefix = '', result = {}) {
  for (const [key, value] of Object.entries(tree)) {
    const keyPath = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object') flatten(value, keyPath, result)
    else result[keyPath] = value
  }
  return result
}

const core = (locale) => flatten(read(locale, 'core'))

test('Close, Save and Fix buttons use the action word, not a look-alike', () => {
  const expected = {
    it: { close: 'Chiudi', fix: 'Correggi' },
    ja: { close: '閉じる', fix: '修正' },
    ko: { close: '닫기', fix: '수정', rename: '저장' },
    nl: { close: 'Sluiten', fix: 'Herstellen' },
    'zh-CN': { close: '关闭', fix: '修复', rename: '保存' },
    de: { close: 'Schließen', cancel: 'Abbrechen' },
  }
  for (const [locale, labels] of Object.entries(expected)) {
    const values = core(locale)
    for (const key of ['common.close', 'chat.threadModals.common.close', 'chat.attachments.common.close']) {
      assert.equal(values[key], labels.close, `${locale} ${key}`)
    }
    if (labels.fix) assert.equal(values['editor.tabBar.aiSelection.fix.label'], labels.fix, `${locale} fix`)
    if (labels.rename) assert.equal(values['chat.threadModals.rename.confirm'], labels.rename, `${locale} rename`)
    if (labels.cancel) assert.equal(values['common.cancel'], labels.cancel, `${locale} cancel`)
  }
  assert.equal(core('ja')['chat.writeConflict.confirm'], '確認', 'preserve the reviewed Japanese confirm action during locale merges')
})

test('a running terminal session is named as running, not as "to live"', () => {
  const live = { it: 'Attiva', ja: '実行中', ko: '실행 중', 'pt-BR': 'Ativa', uk: 'Активний', vi: 'Đang chạy', 'zh-CN': '运行中' }
  for (const [locale, value] of Object.entries(live)) {
    const values = core(locale)
    assert.equal(values['terminal.common.status.live'], value, locale)
    assert.equal(values['terminal.viewport.sessionState.live'], value, locale)
  }
  assert.equal(core('ja')['terminal.common.status.closed'], '閉じました')
  assert.equal(core('zh-CN')['terminal.common.status.closing'], '正在关闭')
})

test('Korean button labels are not dictionary-form verbs', () => {
  for (const namespace of ['core', 'settings']) {
    const english = flatten(read('en', namespace))
    const offenders = Object.entries(flatten(read('ko', namespace)))
      .filter(([key, value]) => typeof value === 'string' && String(english[key] || '').length <= 25)
      // "마다" means "every", as in a schedule; it is not a verb ending.
      .filter(([, value]) => value.length <= 12 && /다$/u.test(value) && !/(?:니|마)다$/u.test(value))
    assert.deepEqual(offenders, [], namespace)
  }
})
