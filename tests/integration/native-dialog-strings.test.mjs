import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { SHIPPED_UI_LOCALES } from '../../src/common/i18n/locale-config.mjs'
import {
  ENGLISH_NATIVE_DIALOG_STRINGS,
  NATIVE_DIALOG_STRINGS,
  NATIVE_DIALOG_STRING_KEYS,
  formatNativeDialogString,
  resolveNativeDialogStrings,
} from '../../src/main/native-dialog-strings.mjs'
import {
  buildRendererCrashLoopDialogOptions,
  buildRendererUnresponsiveDialogOptions,
} from '../../src/main/renderer-crash-recovery.mjs'
import { pseudoLocalizeMessage } from '../../scripts/generate-pseudo-locale.mjs'

const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()

test('every shipped locale translates every native dialog string with the same placeholders', () => {
  assert.deepEqual(Object.keys(NATIVE_DIALOG_STRINGS).sort(), [...SHIPPED_UI_LOCALES].sort())
  for (const locale of SHIPPED_UI_LOCALES) {
    for (const key of NATIVE_DIALOG_STRING_KEYS) {
      const value = NATIVE_DIALOG_STRINGS[locale][key]
      assert.equal(typeof value, 'string', `${locale}.${key}`)
      assert.ok(value.trim(), `${locale}.${key}`)
      assert.deepEqual(placeholders(value), placeholders(ENGLISH_NATIVE_DIALOG_STRINGS[key]), `${locale}.${key}`)
      if (locale !== 'en' && locale !== 'en-XA' && !['quit', 'wait'].includes(key)) {
        assert.notEqual(value, ENGLISH_NATIVE_DIALOG_STRINGS[key], `${locale}.${key} is still English`)
      }
    }
  }
})

test('the pseudo locale matches the generator output', () => {
  for (const key of NATIVE_DIALOG_STRING_KEYS) {
    assert.equal(NATIVE_DIALOG_STRINGS['en-XA'][key], pseudoLocalizeMessage(ENGLISH_NATIVE_DIALOG_STRINGS[key]), key)
  }
})

test('native dialogs follow the chosen interface language, then the OS language for System default', () => {
  assert.equal(resolveNativeDialogStrings('pt-BR').reload, NATIVE_DIALOG_STRINGS['pt-BR'].reload)
  assert.equal(resolveNativeDialogStrings('system', { languages: ['de-DE', 'en-US'] }).quit, NATIVE_DIALOG_STRINGS.de.quit)
  assert.equal(resolveNativeDialogStrings('system', { languages: ['xx-YY'] }).reload, ENGLISH_NATIVE_DIALOG_STRINGS.reload)
  assert.equal(resolveNativeDialogStrings(undefined).reload, ENGLISH_NATIVE_DIALOG_STRINGS.reload)
})

test('crash and unresponsive boxes use the resolved strings and keep their button order', () => {
  const ja = resolveNativeDialogStrings('ja')
  const crash = buildRendererCrashLoopDialogOptions({ reason: 'crashed', exitCode: 5, crashCount: 3 }, ja)
  assert.equal(crash.message, ja.crashLoopMessage)
  assert.deepEqual(crash.buttons, [ja.reload, ja.quit])
  assert.equal(crash.detail, formatNativeDialogString(ja.crashLoopDetail, { count: 3, reason: 'crashed', code: 5 }))
  assert.match(crash.detail, /3/)
  assert.doesNotMatch(crash.detail, /\{(count|reason|code)\}/)
  const hang = buildRendererUnresponsiveDialogOptions(ja)
  assert.deepEqual(hang.buttons, [ja.wait, ja.reload])
  assert.equal(buildRendererCrashLoopDialogOptions().buttons[0], 'Reload ADDOM')
})

test('main-only dialogs no longer hard-code English text', () => {
  const read = (file) => fs.readFileSync(path.join(process.cwd(), file), 'utf8')
  for (const [file, text] of [
    ['src/main/attachments/attachment-actions-service.mjs', 'Save attachment as'],
    ['src/main/index.mjs', 'couldn\'t display this screen'],
    ['src/main/renderer-crash-recovery.mjs', 'keeps crashing'],
  ]) {
    assert.ok(!read(file).includes(text), `${file} still contains "${text}"`)
  }
  assert.match(read('src/main/index.mjs'), /getDialogStrings: getNativeDialogStrings/)
})

test('the tray menu and the attachment filter use the resolved strings and follow language changes', () => {
  const read = (file) => fs.readFileSync(path.join(process.cwd(), file), 'utf8')
  const tray = read('src/main/app-tray.mjs')
  assert.ok(!/label: '(Open ADDOM|Quit)'/.test(read('src/main/index.mjs') + tray), 'tray menu still hard-codes English labels')
  assert.match(tray, /label: strings\.trayOpen/)
  assert.match(tray, /label: strings\.quit/)
  assert.match(read('src/main/index.mjs'), /onUiLocaleChange: \(\) => tray\?\.refresh\(\)/)
  assert.match(read('src/main/main-ipc-registration.mjs'), /registerSettingsHandlers\(\{ onUiLocaleChange \}\)/)
  assert.match(read('src/main/ipc-handlers/settings.mjs'), /hasOwnProperty\.call\(safePatch, 'uiLocale'\)\) onUiLocaleChange\(\)/)
  assert.match(read('src/main/attachments/attachment-actions-service.mjs'), /name: strings\.allFilesFilter/)
  assert.equal(resolveNativeDialogStrings('pt-BR').trayOpen, 'Abrir o ADDOM')
  assert.equal(resolveNativeDialogStrings('pt-BR').allFilesFilter, 'Todos os arquivos')
})
