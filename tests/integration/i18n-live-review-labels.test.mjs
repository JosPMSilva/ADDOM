import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

const root = path.resolve('src/renderer/i18n/locales')
const read = (locale, namespace) => JSON.parse(fs.readFileSync(path.join(root, locale, `${namespace}.json`), 'utf8'))

test('pt-BR agent configuration and project safety prompts render localized prose', () => {
  const t = createRendererTranslator({ locale: 'pt-BR' })
  assert.equal(t('settings:blocks.moaAgents.backToAgents'), 'Voltar para Agentes')
  assert.equal(t('settings:blocks.moaAgents.runtime.liveAgents'), 'Agentes ao mesmo tempo')
  assert.equal(t('core:agentQuickMenu.selectedOther', { count: 3 }), '3 funções selecionadas')
  assert.equal(t('core:uiLabels.provider'), 'Provedor')
  assert.equal(t('core:projectEntry.empty.title'), 'Nenhum projeto recente')
  assert.equal(t('core:projectEntry.home.keysLocal'), 'As chaves de API são criptografadas e ficam neste computador.')
  assert.equal(t('core:toolApprovalOverlay.production.deny'), 'Negar')
  assert.equal(t('core:chat.roleConfirmation.saveRole'), 'Salvar função')
  assert.equal(t('core:chat.roleConfirmation.roleName'), 'Nome da função')
  assert.equal(t('core:chat.controlRail.collaborationMode.defaultLabel'), 'Modo de colaboração nativo')
  assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), 'Diretório de trabalho: /project')
  assert.match(t('settings:blocks.appearanceMode.description'), /interface clara ou escura/)
  assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count: 2 }), 'Anexar 2 arquivos enviados ao conhecimento do projeto.')
})

test('new agent menu and navigation phrases are translated in every non-English locale', () => {
  const sourceCore = read('en', 'core')
  const sourceSettings = read('en', 'settings')
  for (const locale of fs.readdirSync(root).filter((code) => !['en', 'en-XA'].includes(code))) {
    const core = read(locale, 'core')
    const settings = read(locale, 'settings')
    for (const key of ['refresh', 'singleHint', 'fanoutHint', 'loading', 'showingFirst', 'selectedOther', 'insert']) {
      assert.notEqual(core.agentQuickMenu[key], sourceCore.agentQuickMenu[key], `${locale} agentQuickMenu.${key}`)
    }
    for (const key of ['settings', 'minimize', 'maximize', 'restore', 'close']) {
      assert.notEqual(core.uiLabels[key], sourceCore.uiLabels[key], `${locale} uiLabels.${key}`)
    }
    assert.notEqual(settings.blocks.moaAgents.backToAgents, sourceSettings.blocks.moaAgents.backToAgents, locale)
    assert.notEqual(core.projectEntry.home.keysLocal, sourceCore.projectEntry.home.keysLocal, locale)
  }
})

test('Spanish settings, approvals and terminal activity render localized instructions', () => {
  const t = createRendererTranslator({ locale: 'es' })
  assert.equal(t('core:projectEntry.empty.title'), 'No hay proyectos recientes')
  assert.equal(t('settings:blocks.moaAgents.runtime.advanced'), 'Límites avanzados')
  assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), 'Directorio de trabajo: /project')
  assert.match(t('settings:blocks.appearanceMode.description'), /interfaz clara u oscura/)
  assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count: 2 }), 'Adjuntar 2 archivos cargados al conocimiento del proyecto.')
})

test('French settings and approval descriptions preserve interpolation in localized prose', () => {
  const t = createRendererTranslator({ locale: 'fr' })
  assert.equal(t('core:projectEntry.empty.title'), 'Aucun projet récent')
  assert.equal(t('settings:blocks.moaAgents.runtime.advanced'), 'Limites avancées')
  assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), 'Répertoire de travail : /project')
  assert.match(t('settings:blocks.appearanceMode.description'), /interface claire ou sombre/)
  assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count: 2 }), 'Joindre 2 fichiers envoyés à la connaissance du projet.')
})

test('German settings and approval descriptions preserve interpolation in localized prose', () => {
  const t = createRendererTranslator({ locale: 'de' })
  assert.equal(t('core:projectEntry.empty.title'), 'Keine zuletzt verwendeten Projekte')
  assert.equal(t('settings:blocks.moaAgents.runtime.advanced'), 'Erweiterte Grenzen')
  assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), 'Arbeitsverzeichnis: /project')
  assert.match(t('settings:blocks.appearanceMode.description'), /helle oder dunkle Oberfläche/)
  assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count: 2 }), '2 hochgeladene Dateien an das Projektwissen anhängen.')
})

test('Italian settings and approval descriptions preserve interpolation in localized prose', () => {
  const t = createRendererTranslator({ locale: 'it' })
  assert.equal(t('core:projectEntry.empty.title'), 'Nessun progetto recente')
  assert.equal(t('settings:blocks.moaAgents.runtime.advanced'), 'Limiti avanzati')
  assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), 'Cartella di lavoro: /project')
  assert.match(t('settings:blocks.appearanceMode.description'), /interfaccia chiara o scura/)
  assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count: 2 }), 'Associa 2 file caricati alla conoscenza del progetto.')
})

test('Dutch settings and approvals render complete localized instructions', () => {
  const t = createRendererTranslator({ locale: 'nl' })
  assert.equal(t('core:projectEntry.empty.title'), 'Geen recente projecten')
  assert.equal(t('settings:blocks.moaAgents.runtime.advanced'), 'Geavanceerde grenzen')
  assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), 'Werkmap: /project')
  assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count: 2 }), 'Voeg 2 geüploade bestanden toe aan projectkennis.')
})

test('pt-BR translations preserve raw technical attachment and shell identifiers', () => {
  const source = read('en', 'settings')
  const target = read('pt-BR', 'settings')
  assert.equal(target.blocks.dataReset.importThread.placeholder, source.blocks.dataReset.importThread.placeholder)
  for (const key of ['powershell', 'pwsh', 'bash', 'zsh', 'git_bash', 'wsl']) {
    assert.equal(target.blocks.terminal.shellOptions[key], source.blocks.terminal.shellOptions[key])
  }
  for (const key of ['geist_mono', 'jetbrains_mono', 'fira_code', 'cascadia_code']) {
    assert.equal(target.blocks.terminal.fontFamilyOptions[key], source.blocks.terminal.fontFamilyOptions[key])
  }
})

test('local model and compaction totals interpolate without English suffixes or plural lookup', () => {
  for (const locale of fs.readdirSync(root)) {
    const t = createRendererTranslator({ locale })
    for (const total of [1, 2]) {
      const running = t('settings:blocks.apiKeys.localProvider.modelCount', { total })
      assert.ok(running.includes(String(total)), locale)
      assert.doesNotMatch(running, /\{\{|modellis|Modelles/)
      assert.ok(t('core:contextSafety.localCompactionResult', { total, before: 4000, after: 1000 }).includes(String(total)), locale)
      for (const key of ['core:editor.diagnostics.outline.hintCount']) {
        const label = t(key, { total })
        assert.ok(label.includes(String(total)), `${locale} ${key}`)
        assert.doesNotMatch(label, /\{\{|\d+s\b/)
      }
    }
  }
})

test('human UI labels translate while tool and backend markers retain their identities', () => {
  for (const locale of fs.readdirSync(root).filter((code) => !['en', 'en-XA'].includes(code))) {
    const core = read(locale, 'core')
    const settings = read(locale, 'settings')
    assert.doesNotMatch(core.chat.roleConfirmation.saveRole, /\[\[canon:save_role\]\]/)
    assert.doesNotMatch(settings.blocks.language.systemDefaultDescription, /\[\[canon:backend\]\]/)
    assert.notEqual(settings.blocks.language.systemDefaultDescription, read('en', 'settings').blocks.language.systemDefaultDescription)
  }
  const source = read('en', 'core')
  assert.match(source.chat.roleConfirmation.allowStagedWrites.description, /\[\[canon:write_file\]\]/)
})

test('approval card titles follow each locale\'s own Git and file wording', () => {
  const titles = (locale) => {
    const t = createRendererTranslator({ locale })
    return ['gitCommit', 'deleteFile', 'stopBackgroundJob'].map((key) => t(`core:toolApprovalOverlay.intent.${key}`))
  }
  assert.deepEqual(titles('pt-BR'), ['Registrar alterações', 'Excluir arquivo', 'Parar tarefa em segundo plano'])
  assert.deepEqual(titles('de'), ['Änderungen committen', 'Datei löschen', 'Hintergrundaufgabe stoppen'])
  const english = read('en', 'core').toolApprovalOverlay.intent
  for (const locale of ['de', 'es', 'fr', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-BR', 'tr', 'uk', 'vi', 'zh-CN']) {
    const intent = read(locale, 'core').toolApprovalOverlay.intent
    for (const key of ['readFile', 'editFiles', 'gitRestoreFile', 'fetchPage', 'installSkill', 'grantAccess']) {
      assert.ok(intent[key] && intent[key] !== english[key], `${locale} ${key}`)
    }
  }
})
