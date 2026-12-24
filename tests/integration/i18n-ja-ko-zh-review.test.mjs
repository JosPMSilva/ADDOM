import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRendererTranslator } from '../../src/renderer/i18n/index.mjs'
import rendererI18n, { initializeRendererI18n } from '../../src/renderer/i18n/init.mjs'
import { extractI18nPlaceholders } from '../../scripts/check-i18n-placeholders.mjs'
import { collectUntranslatedEntries } from '../../scripts/check-i18n-untranslated.mjs'

const locales = ['ja', 'ko', 'zh-CN']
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

const expected = {
  ja: {
    workdir: '作業ディレクトリ: /project',
    terminal: '検索端末 の出力を読み取り中',
    knowledge: (count) => `アップロード済みの ${count} ファイルをプロジェクトナレッジに追加してください。`,
    threads: (count) => `${count} 件のスレッド`,
    changes: '3 件の変更',
    access: 'プロジェクトナレッジは現在 OpenAI API キーによるアクセスが必要です。このパネルを使用するには、プロバイダーを API キーモードに切り替えてください。',
    host: '分離環境を利用できません。代わりにこのコンピューターでインストールを実行できます。',
    history: 'プロジェクト「例」の会話履歴を消去しますか？\n\nプロジェクトのファイルは削除されません。',
    appearance: 'ライトまたはダークの画面を選択するか、システム設定に合わせます。',
  },
  ko: {
    workdir: '작업 디렉터리: /project',
    terminal: '검색 단말의 출력 읽는 중',
    knowledge: (count) => `업로드한 파일 ${count}개를 프로젝트 지식에 연결하세요.`,
    threads: (count) => `스레드 ${count}개`,
    changes: '변경 3개',
    access: '프로젝트 지식은 현재 OpenAI API 키 접근이 필요합니다. 이 패널을 사용하려면 공급자를 API 키 모드로 전환하세요.',
    host: '격리 환경을 사용할 수 없습니다. 대신 내 컴퓨터에서 이 설치를 실행할 수 있습니다.',
    history: '프로젝트 "예제"의 대화 기록을 지울까요?\n\n프로젝트 파일은 삭제되지 않습니다.',
    appearance: '밝거나 어두운 인터페이스를 선택하거나 시스템 설정을 따르세요.',
  },
  'zh-CN': {
    workdir: '工作目录：/project',
    terminal: '正在读取 检索终端 的输出',
    knowledge: (count) => `将 ${count} 个已上传文件添加到项目知识。`,
    threads: (count) => `${count} 个对话`,
    changes: '3 项更改',
    access: '项目知识目前需要通过 OpenAI API 密钥访问。请将提供商切换到 API 密钥模式以使用此面板。',
    host: '隔离环境不可用；你可以改为在你的电脑上运行此安装。',
    history: '要清除项目“示例”的聊天记录吗？\n\n这不会删除项目文件。',
    appearance: '选择浅色或深色界面，或跟随系统设置。',
  },
}

for (const [index, locale] of locales.entries()) {
  test(`${locale} renders complete settings, approval and project safety descriptions`, () => {
    const t = createRendererTranslator({ locale })
    const copy = expected[locale]
    assert.equal(t('settings:blocks.openAiKnowledgeBase.notices.accountModeUnsupported'), copy.access)
    assert.equal(t('settings:blocks.appearanceMode.description'), copy.appearance)
    assert.equal(t('core:toolApprovalOverlay.intent.scopeSandboxUnavailable'), copy.host)
    assert.equal(t('core:projectEntry.clearProjectHistoryDialog.message', { name: ['例', '예제', '示例'][index] }), copy.history)
    assert.equal(t('core:toolApprovalOverlay.intent.scopeWorkingDirectory', { cwd: '/project' }), copy.workdir)
  })

  test(`${locale} renders interpolation and ICU counts without English plural suffixes`, async () => {
    await initializeRendererI18n({ uiLocale: locale })
    const t = createRendererTranslator({ locale })
    const copy = expected[locale]
    for (const count of [1, 2, 5]) {
      assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOne', { count }), copy.knowledge(count))
      assert.equal(t('settings:blocks.openAiKnowledgeBase.nextStep.attachPendingOther', { count }), copy.knowledge(count))
      assert.equal(rendererI18n.t('core:projectEntry.recentProjects.threadCount', { count, lng: locale }), copy.threads(count))
    }
    assert.equal(t('core:companionDock.document.changeCount', { count: 3 }), copy.changes)
    assert.equal(t('core:executionStream.progress.terminalReadNamed', {
      terminalLabel: ['検索端末', '검색 단말', '检索终端'][index],
    }), copy.terminal)
  })

  test(`${locale} preserves all core/settings keys, placeholders and canonical tool markers`, () => {
    for (const namespace of ['core', 'settings']) {
      const source = flatten(read('en', namespace))
      const target = flatten(read(locale, namespace))
      assert.deepEqual(Object.keys(target).sort(), Object.keys(source).sort(), namespace)
      for (const [key, value] of Object.entries(source)) {
        assert.deepEqual([...extractI18nPlaceholders(target[key])].sort(), [...extractI18nPlaceholders(value)].sort(), key)
        const markers = (text) => [...new Set(text.match(/\[\[canon:[a-z0-9_]+\]\]/g) || [])].sort()
        assert.deepEqual(markers(target[key]), markers(value), key)
        assert.doesNotMatch(target[key], /\uFFFD/, key)
      }
    }
  })
}

test('remaining English identities are restricted to reviewed technical terms', () => {
  const common = [
    'core:terminal.viewport.context.terminalFontSize',
    'settings:blocks.dataReset.importThread.placeholder',
    ...['geist_mono', 'jetbrains_mono', 'fira_code', 'cascadia_code'].map((key) => `settings:blocks.terminal.fontFamilyOptions.${key}`),
    ...['powershell', 'pwsh', 'bash', 'zsh', 'git_bash', 'wsl'].map((key) => `settings:blocks.terminal.shellOptions.${key}`),
    // Proper names of code color schemes.
    ...['github', 'one'].map((key) => `settings:blocks.syntaxScheme.schemes.${key}`),
    // The compact AI label on the editor toolbar.
    'core:editor.tabBar.ai',
    // Git is a product name.
    'core:panelLauncher.git',
    // A file name.
    'core:memoryPanel.instructions.order.agents',
  ]
  const japanese = [
    'core:browserPreview.requests.ok',
    'core:terminal.common.ai', 'core:threadDrawer.previewRole.assistant',
    'settings:blocks.moaAgents.templateGallery.categories.devops',
  ]
  // Korean once rendered the AI acronym as "all-inclusive"; it keeps the acronym instead.
  const korean = ['core:terminal.common.ai', 'core:threadDrawer.previewRole.assistant']
  const specific = { ja: japanese, ko: korean }
  const report = collectUntranslatedEntries()
  for (const locale of locales) {
    assert.deepEqual(report[locale].entries.sort(), [...common, ...(specific[locale] || [])].sort(), locale)
  }
})
