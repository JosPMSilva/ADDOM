import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
import rendererI18n, { initializeRendererI18n } from '../../src/renderer/i18n/init.mjs'
import { extractI18nPlaceholders } from '../../scripts/check-i18n-placeholders.mjs'
import { collectUntranslatedEntries } from '../../scripts/check-i18n-untranslated.mjs'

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

test('Ukrainian renders complete settings and approval guidance', () => {
  const t = createRendererTranslator({ locale: 'uk' })
  assert.equal(t('settings:blocks.moaAgents.runtime.advanced'), 'Розширені обмеження')
  assert.equal(t('settings:blocks.openAiKnowledgeBase.notices.accountModeUnsupported'),
    'Знання проєкту наразі потребують доступу через ключ API OpenAI. Щоб використовувати цю панель, перемкніть постачальника в режим ключа API.')
  assert.equal(t('core:toolApprovalOverlay.intent.scopeSandboxUnavailable'),
    'Ізольоване середовище недоступне; натомість можна запустити це встановлення на вашому комп’ютері.')
  assert.equal(t('core:chat.composer.placeholder.selectThread'), 'Виберіть або створіть чат, щоб продовжити…')
})

test('Ukrainian interpolation preserves directories, names, budgets and safety paragraphs', () => {
  const t = createRendererTranslator({ locale: 'uk' })
  assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), 'Робоча тека: /project')
  assert.equal(t('core:executionStream.progress.terminalReadNamed', { terminalLabel: 'Консоль' }), 'Читання виведення з Консоль')
  assert.equal(t('core:projectEntry.clearProjectHistoryDialog.message', { name: 'Приклад' }),
    'Очистити історію розмов проєкту «Приклад»?\n\nФайли проєкту не буде видалено.')
  assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOne', { count: 1 }),
    'Додайте завантажений файл до знань проєкту. Кількість: 1.')
  assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count: 3 }),
    'Додайте завантажені файли до знань проєкту. Кількість: 3.')
})

test('Ukrainian recent-chat counts use Ukrainian ICU plural forms', async () => {
  await initializeRendererI18n({ uiLocale: 'uk' })
  for (const [count, expected] of [[1, '1 чат'], [2, '2 чати'], [5, '5 чатів'], [21, '21 чат'], [22, '22 чати'], [1.5, '1,5 чату']]) {
    assert.equal(rendererI18n.t('core:projectEntry.recentProjects.threadCount', { count, lng: 'uk' }), expected)
  }
})

test('Ukrainian preserves keys, interpolation names and canonical marker identities', () => {
  const markers = (value) => [...new Set(value.match(/\[\[canon:[a-z0-9_]+\]\]/g) || [])].sort()
  for (const namespace of ['core', 'settings']) {
    const source = flatten(read('en', namespace))
    const target = flatten(read('uk', namespace))
    assert.deepEqual(Object.keys(target).sort(), Object.keys(source).sort(), namespace)
    for (const [key, value] of Object.entries(source)) {
      assert.deepEqual([...extractI18nPlaceholders(target[key])].sort(), [...extractI18nPlaceholders(value)].sort(), key)
      assert.deepEqual(markers(target[key]), markers(value), key)
      assert.doesNotMatch(target[key], /\uFFFD/, key)
    }
  }
})

test('Ukrainian remaining English identities are reviewed technical terms only', () => {
  const technical = [
    'core:panelLauncher.git',
    'core:terminal.viewport.context.terminalFontSize',
    'settings:blocks.dataReset.importThread.placeholder',
    'settings:blocks.moaAgents.templateGallery.categories.devops',
    ...['geist_mono', 'jetbrains_mono', 'fira_code', 'cascadia_code'].map((key) => `settings:blocks.terminal.fontFamilyOptions.${key}`),
    ...['powershell', 'pwsh', 'bash', 'zsh', 'git_bash', 'wsl'].map((key) => `settings:blocks.terminal.shellOptions.${key}`),
    // Proper names of code color schemes.
    ...['github', 'one'].map((key) => `settings:blocks.syntaxScheme.schemes.${key}`),
    // A file name.
    'core:browserPreview.requests.ok',
    'core:memoryPanel.instructions.order.agents',
  ]
  assert.deepEqual(collectUntranslatedEntries().uk.entries.sort(), technical.sort())
})
