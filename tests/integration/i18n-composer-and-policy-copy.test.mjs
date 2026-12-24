import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'

const ownedLocales = ['ja', 'ko', 'zh-CN', 'uk', 'vi', 'it', 'pt-BR']

test('composer, context meter and editor controls use translated catalog copy', () => {
  const expected = {
    ja: ['ファイルを添付する', 'コンテキストウィンドウ: 0% 使用（100% 残り）、空のスレッド', '行をステージ'],
    ko: ['파일 첨부', '컨텍스트 창: 0% 사용(100% 남음), 빈 스레드', '줄 스테이징'],
    'zh-CN': ['附加文件', '上下文窗口：已使用 0%（剩余 100%），空对话', '暂存行'],
    uk: ['Прикріпити файли', 'Вікно контексту: використано 0% (залишилось 100%), порожній чат', 'Підготувати рядки'],
    vi: ['Đính kèm tập tin', 'Cửa sổ ngữ cảnh: đã dùng 0% (còn 100%), cuộc trò chuyện trống', 'Đưa các dòng vào vùng chờ'],
    it: ['Allega file', 'Finestra di contesto: 0% usato (100% disponibile), conversazione vuota', 'Prepara righe'],
    'pt-BR': ['Anexar arquivos', 'Janela de contexto: 0% usado (100% disponível), conversa vazia', 'Preparar linhas'],
  }
  for (const locale of ownedLocales) {
    const t = createRendererTranslator({ locale })
    const keys = ['core:chat.controlRail.attach.files', 'core:chat.contextMeter.title.contextWindowEmptyThread', 'core:editor.git.widget.stageLines']
    assert.deepEqual(keys.map((key) => t(key)), expected[locale], locale)
  }
})

test('tool policy, context and compliance messages preserve interpolation in every owned locale', () => {
  const english = createRendererTranslator({ locale: 'en' })
  for (const locale of ownedLocales) {
    const t = createRendererTranslator({ locale })
    const values = { usedPercent: 25, remainingPercent: 75, used: '2k', modelLimit: '8k' }
    const context = t('core:chat.contextMeter.title.contextWindow', values)
    for (const value of Object.values(values)) assert.ok(context.includes(String(value)), `${locale}: ${value}`)
    assert.notEqual(context, english('core:chat.contextMeter.title.contextWindow', values), locale)
    const switchNotice = t('core:chat.compliance.providerSwitch', { from: 'Provider A', to: 'Provider B' })
    assert.ok(switchNotice.includes('Provider A'), locale)
    assert.ok(switchNotice.includes('Provider B'), locale)
    assert.notEqual(switchNotice, english('core:chat.compliance.providerSwitch', { from: 'Provider A', to: 'Provider B' }), locale)
    const terminal = t('core:toolApprovalOverlay.policy.terminalVisibleReuse', { sessionId: 'session-42' })
    assert.ok(terminal.includes('session-42'), locale)
    assert.notEqual(terminal, english('core:toolApprovalOverlay.policy.terminalVisibleReuse', { sessionId: 'session-42' }), locale)
    const sandbox = t('core:toolApprovalPolicy.runCommand.warnings.strictEgressUnsupported')
    assert.notEqual(sandbox, english('core:toolApprovalPolicy.runCommand.warnings.strictEgressUnsupported'), locale)
    assert.doesNotMatch([context, switchNotice, terminal, sandbox].join('\n'), /\{\{|\[\[canon:/, locale)
  }
})

test('default titles and editor actions do not bring back known word-for-word mistranslations', () => {
  const titles = ['新しいスレッド', '새 스레드', '新对话', 'Новий чат', 'Cuộc trò chuyện mới', 'Nuova conversazione', 'Nova conversa']
  const closeLabels = ['閉じる', '닫기', '关闭', 'Закрити', 'Đóng', 'Chiudi', 'Fechar']
  for (const [index, locale] of ownedLocales.entries()) {
    const t = createRendererTranslator({ locale })
    assert.equal(t('core:threadDrawer.defaultTitle'), titles[index], locale)
    assert.equal(t('core:editor.git.widget.close'), closeLabels[index], locale)
    const compileHint = t('core:editor.diagnostics.setupHints.messages.formatting.clangCompileContextRequired')
    assert.ok(compileHint.includes('compile_commands.json'), locale)
    assert.ok(compileHint.includes('compile_flags.txt'), locale)
    const formatHint = t('core:editor.diagnostics.setupHints.messages.codeActions.clangFormatConfigRequired')
    assert.ok(formatHint.includes('.clang-format'), locale)
    assert.ok(formatHint.includes('_clang-format'), locale)
  }
})
