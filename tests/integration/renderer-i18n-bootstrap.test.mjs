import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const {
  default: rendererI18n,
  initializeRendererI18n,
  resolveActiveRendererUiLocale,
} = await import('../../src/renderer/i18n/init.mjs')

const repoRoot = path.resolve(import.meta.dirname, '..', '..')
const localesRoot = path.join(repoRoot, 'src', 'renderer', 'i18n', 'locales')

function collectStringLeaves(value, out = []) {
  if (typeof value === 'string') {
    out.push(value)
    return out
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectStringLeaves(entry, out)
    return out
  }
  if (value && typeof value === 'object') {
    for (const entry of Object.values(value)) collectStringLeaves(entry, out)
  }
  return out
}

function findSuspiciousMojibake(text = '') {
  const issues = []
  if (text.includes('\uFFFD')) issues.push('replacement-char')
  if (/\?\?+/.test(text)) issues.push('double-question-mark')
  if (/[\p{L}\p{N}]\?[\p{L}\p{N}]/u.test(text)) issues.push('broken-in-word-question-mark')
  if (/(^|[\s([{"'/:])\?[\p{L}\p{N}]/u.test(text)) issues.push('broken-leading-question-mark')
  return issues
}

test('initial language follows the OS and updates the document language when changed', async () => {
  const previousDocument = globalThis.document
  globalThis.document = { documentElement: { lang: 'en' } }
  try {
    await initializeRendererI18n({ language: 'pt-PT', languages: ['pt-PT'] })
    assert.equal(rendererI18n.language, 'pt-BR')
    assert.equal(document.documentElement.lang, 'pt-BR')
    await initializeRendererI18n({ uiLocale: 'ja' })
    assert.equal(document.documentElement.lang, 'ja')
    await initializeRendererI18n({ uiLocale: 'system', language: 'sv-SE', languages: ['sv-SE'] })
    assert.equal(document.documentElement.lang, 'en')
  } finally { globalThis.document = previousDocument }
})

test('renderer i18n initializes with shipped renderer locale resources', async () => {
  const instance = await initializeRendererI18n({
    uiLocale: 'es',
  })

  assert.equal(instance, rendererI18n)
  assert.equal(rendererI18n.isInitialized, true)
  assert.equal(rendererI18n.language, 'es')
  assert.equal(rendererI18n.hasResourceBundle('en', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('es', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('pt-BR', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('fr', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('de', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('ja', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('zh-CN', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('ko', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('it', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('nl', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('pl', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('tr', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('uk', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('id', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('vi', 'core'), true)
  assert.equal(rendererI18n.hasResourceBundle('en-XA', 'core'), true)
  assert.equal(rendererI18n.t('app.confirmDialog.confirm', { ns: 'core' }), 'Confirmar')
  assert.equal(rendererI18n.t('settings:blocks.executionMode.mode.ask'), 'Ask')
  assert.equal(rendererI18n.t('core:backgroundJobs.title'), 'Comandos')
  assert.match(
    rendererI18n.t('settings:blocks.language.systemDefaultDescription'),
    /respuestas del asistente dependen de tu solicitud/,
  )
  assert.equal(rendererI18n.t('core:chat.planDirection.create'), 'Crear plan')
  assert.equal(rendererI18n.exists('core:chat.planInteraction.implementPlan'), false)
  assert.match(
    rendererI18n.t('core:chat.roleConfirmation.allowStagedWrites.description'),
    /\bwrite_file\b/,
  )
  assert.match(
    rendererI18n.t('settings:blocks.moaAgents.description'),
    /\bagentes.*roles guardados.*opcionales\b/i,
  )
})

test('renderer i18n resolves system locale requests through the shipped-language gate', () => {
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'en-US' }), 'en')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'es-MX' }), 'es')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'pt-PT' }), 'pt-BR')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'fr-CA' }), 'fr')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'de-AT' }), 'de')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'ja-JP' }), 'ja')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'zh-Hans-CN' }), 'zh-CN')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'ko-KR' }), 'ko')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'it-IT' }), 'it')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'nl-BE' }), 'nl')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'pl-PL' }), 'pl')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'tr-TR' }), 'tr')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'uk-UA' }), 'uk')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'id-ID' }), 'id')
  assert.equal(resolveActiveRendererUiLocale('system', { language: 'vi-VN' }), 'vi')
  assert.equal(resolveActiveRendererUiLocale('en-XA'), 'en-XA')
})

test('renderer i18n supports both ICU messages and brace-style placeholders in renderer catalogs', async () => {
  await initializeRendererI18n({
    uiLocale: 'en',
  })

  assert.equal(
    rendererI18n.t('core:projectEntry.clearProjectHistoryDialog.message', { name: 'Ada' }),
    'Clear transcript history for project "Ada"?\n\nThis does not delete project files.',
  )

  assert.equal(
    rendererI18n.t('core:memoryPanel.visibleCount.eventOther', { count: 7 }),
    '7 events',
  )

  assert.equal(
    rendererI18n.t('core:projectEntry.recentProjects.projectCount', { count: 2 }),
    '2 projects',
  )
  for (const [locale, expected] of [
    ['pl', ['1 zdarzenie', '2 zdarzenia', '5 zdarzeń', '21 zdarzeń']],
    ['uk', ['1 подія', '2 події', '5 подій', '21 подія']],
  ]) {
    for (const [index, count] of [1, 2, 5, 21].entries()) {
      assert.equal(rendererI18n.t('core:memoryPanel.visibleCount.eventOther', { lng: locale, count }), expected[index])
    }
  }
})

test('renderer i18n keeps canonical English scoped to product terms instead of leaking into localized composer and terminal labels', async () => {
  await initializeRendererI18n({
    uiLocale: 'en',
  })

  const shippedLocales = [
    'es',
    'pt-BR',
    'fr',
    'de',
    'ja',
    'zh-CN',
    'ko',
    'it',
    'nl',
    'pl',
    'tr',
    'uk',
    'id',
    'vi',
  ]

  for (const locale of shippedLocales) {
    assert.doesNotMatch(
      rendererI18n.t('core:chat.composer.placeholder.execute', { lng: locale }),
      /\bAsk\b/,
    )
    assert.doesNotMatch(
      rendererI18n.t('core:chat.composer.placeholder.plan', { lng: locale }),
      /\bAsk\b/,
    )
    assert.doesNotMatch(
      rendererI18n.t('core:commandPalette.commands.memory.openPanel.title', {
        lng: locale,
      }),
      /\bMemory\b/,
    )
    assert.doesNotMatch(
      rendererI18n.t('settings:blocks.commandSafety.description', { lng: locale }),
      /\bpermission mode\b/i,
    )
    assert.doesNotMatch(
      rendererI18n.t('settings:alerts.executionModeSaveFailed.message', { lng: locale }),
      /\bpermission mode\b/i,
    )
    assert.doesNotMatch(
      rendererI18n.t('core:chat.composer.placeholder.selectThread', { lng: locale }),
      /\bthread\b/i,
    )
    assert.doesNotMatch(
      rendererI18n.t('core:terminal.globalIndicator.threadCount', {
        lng: locale,
        count: 2,
        suffix: 's',
      }),
      /\bthread\b/i,
    )
    assert.doesNotMatch(
      rendererI18n.t('settings:blocks.terminal.fontSizeLabel', { lng: locale }),
      /^Font size$/i,
    )
    assert.doesNotMatch(
      rendererI18n.t('settings:blocks.terminal.fontSizeDescription', { lng: locale }),
      /Base xterm font size/i,
    )
    assert.doesNotMatch(
      rendererI18n.t('settings:blocks.terminal.scrollbackLabel', { lng: locale }),
      /^Scrollback lines$/i,
    )
    assert.doesNotMatch(
      rendererI18n.t('settings:blocks.terminal.scrollbackDescription', { lng: locale }),
      /How much terminal history/i,
    )
  }

  assert.equal(
    rendererI18n.t('core:terminal.dock.state.userTakeover', { lng: 'pt-BR' }),
    'Você está no controle',
  )
  assert.equal(
    rendererI18n.t('core:terminal.dock.state.aiControlling', { lng: 'pt-BR' }),
    'IA no controle',
  )
  assert.equal(
    rendererI18n.t('core:terminal.dock.browser.actions.handBackToAi', { lng: 'pt-BR' }),
    'Devolver o controle à IA',
  )
  assert.equal(
    rendererI18n.t('settings:blocks.uiScaling.chatTypographyScale', { lng: 'en' }),
    'Text size',
  )
  assert.equal(
    rendererI18n.t('settings:blocks.uiScaling.chatTypographyScale', { lng: 'pt-BR' }),
    'Tamanho do texto',
  )
})

test('renderer locale catalogs and composer status copy stay free of mojibake markers', () => {
  const localeCodes = fs.readdirSync(localesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((locale) => locale !== 'en' && locale !== 'en-XA')

  const failures = []

  for (const locale of localeCodes) {
    for (const fileName of ['core.json', 'settings.json']) {
      const absolutePath = path.join(localesRoot, locale, fileName)
      const parsed = JSON.parse(fs.readFileSync(absolutePath, 'utf8'))
      for (const text of collectStringLeaves(parsed)) {
        const issues = findSuspiciousMojibake(text)
        if (issues.length > 0) {
          failures.push(`${locale}/${fileName}: ${issues.join(', ')} :: ${text}`)
          break
        }
      }
    }
  }

  const composerActionsPath = path.join(
    repoRoot,
    'src',
    'renderer',
    'components',
    'chat',
    'use-chat-panel-composer-actions.mjs',
  )
  const composerActionsText = fs.readFileSync(composerActionsPath, 'utf8')
  if (
    composerActionsText.includes('?? Council failed:')
    || composerActionsText.includes('??? Council outputs collected')
    || composerActionsText.includes('â€”')
  ) {
    failures.push('use-chat-panel-composer-actions.mjs: broken council/pipeline status copy')
  }

  assert.deepEqual(failures, [])
})

test('in dev, the locale files a hot update swaps follow the order of the resources they replace', async () => {
  const { RENDERER_I18N_LOCALES, RENDERER_I18N_RESOURCES, RENDERER_I18N_NAMESPACES } = await import('../../src/renderer/i18n/index.mjs')
  const source = fs.readFileSync(new URL('../../src/renderer/i18n/index.mjs', import.meta.url), 'utf8')
  const accepted = [...source.slice(source.indexOf('import.meta.hot.accept([')).matchAll(/'(\.\/locales\/[^']+\.json)'/g)].map((match) => match[1])
  const slots = RENDERER_I18N_LOCALES.flatMap((locale) => RENDERER_I18N_NAMESPACES.map((namespace) => `./locales/${locale}/${namespace}.json`))
  assert.deepEqual(accepted, slots)
  // The swap writes into the namespace objects, so they are not frozen.
  assert.equal(Object.isFrozen(RENDERER_I18N_RESOURCES.en.core), false)
})
