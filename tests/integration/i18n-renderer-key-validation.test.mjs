import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { collectRendererTranslationReferences, validateRendererTranslationKeys } from '../../scripts/check-i18n-renderer-keys.mjs'

test('renderer key extraction handles JSX, optional calls, conditionals and relative default namespaces', () => {
  const references = collectRendererTranslationReferences(`
    const key = 'core:common.save';
    function Settings() {
      const t = useSettingsTranslator(['settings', 'core']);
      return <button title={t?.(flag ? 'blocks.first' : 'blocks.second', { defaultValue: 'Choice' })}>{t(key)}</button>;
    }
    function Core() {
      const { t } = useRendererTranslation(['core']);
      return t('common.cancel', { defaultValue: 'Cancel' });
    }
  `)
  assert.deepEqual(references.map(({ key, namespaces }) => ({ key, namespaces })).sort((a, b) => a.key.localeCompare(b.key)), [
    { key: 'blocks.first', namespaces: ['settings', 'core'] },
    { key: 'blocks.second', namespaces: ['settings', 'core'] },
    { key: 'core:common.save', namespaces: ['settings', 'core'] },
    { key: 'common.cancel', namespaces: ['core'] },
  ].sort((a, b) => a.key.localeCompare(b.key)))
})

test('known translation wrappers apply their runtime key prefixes and argument positions', () => {
  const references = collectRendererTranslationReferences(`
    translateExecutionLabel('clusters.tool', 'Ran {{count}} tools');
    translateExecutionLabel('status.running', 'Running');
    translateBootstrapFailure('reload', 'Reload app');
    translateRendererText(t, 'core:toolApprovalPolicy.common.unknown', '(unknown)');
    translate(t, 'core:permission.title', 'Permission');
    translateContextMeterText('core:chat.contextMeter.tooltipTitle', 'Context window:');
    // t('core:comment.fake') is not a real call
    const prose = "t('core:string.fake')";
  `)
  assert.deepEqual(references.map(({ key, defaultValue }) => ({ key, defaultValue })), [
    { key: 'core:executionStream.clusters.tool', defaultValue: 'Ran {{count}} tools' },
    { key: 'core:executionStream.status.running', defaultValue: 'Running' },
    { key: 'core:startup.bootstrapFailure.reload', defaultValue: 'Reload app' },
    { key: 'core:toolApprovalPolicy.common.unknown', defaultValue: '(unknown)' },
    { key: 'core:permission.title', defaultValue: 'Permission' },
    { key: 'core:chat.contextMeter.tooltipTitle', defaultValue: 'Context window:' },
  ])
})

test('wrapper parameters shadow unrelated static variables and dynamic keys stay dynamic', () => {
  const references = collectRendererTranslationReferences(`
    const key = 'actionDenied';
    function translateExecutionLabel(key, defaultValue) {
      return i18n.t(\`core:executionStream.\${key}\`, { defaultValue });
    }
    t(runtimeKey, { defaultValue: 'Runtime label' });
    t(\`core:tools.\${runtimeKey}\`, { defaultValue: 'Runtime label' });
    t('core:common.' + (flag ? 'yes' : 'no'));
  `)
  assert.deepEqual(references.map(({ key }) => key), ['core:common.yes', 'core:common.no'])
})

test('static descriptor keys passed indirectly to translators are checked', () => {
  const references = collectRendererTranslationReferences(`
    const rows = [{ labelKey: 'core:memory.scope', defaultValue: 'Scope' }];
    rows.map(row => t(row.labelKey, { defaultValue: row.defaultValue }));
  `)
  assert.equal(references.length, 1)
  assert.equal(references[0].key, 'core:memory.scope')
  assert.equal(references[0].defaultValue, 'Scope')
})

test('an unrelated locally declared t function is not a translator', () => {
  assert.deepEqual(collectRendererTranslationReferences(`
    const t = value => value.toUpperCase();
    t('ordinary text');
  `), [])
})

test('nested independent translators do not change the outer default namespace', () => {
  const references = collectRendererTranslationReferences(`
    function Outer() {
      const { t } = useRendererTranslation(['core']);
      function Inner() { const t = useSettingsTranslator(); return t('inner'); }
      return t('outer');
    }
  `)
  assert.deepEqual(references.map(({ key, namespaces }) => ({ key, namespaces })), [
    { key: 'inner', namespaces: ['settings', 'core'] },
    { key: 'outer', namespaces: ['core'] },
  ])
})

test('every static translation key used by the checked-in renderer exists in English', () => {
  assert.deepEqual(validateRendererTranslationKeys().issues, [])
})

test('a missing renderer key fails even when all locale catalogs have key parity', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-renderer-keys-'))
  try {
    const rendererRoot = path.join(root, 'renderer')
    const localesRoot = path.join(root, 'locales')
    fs.mkdirSync(rendererRoot)
    fs.mkdirSync(path.join(localesRoot, 'en'), { recursive: true })
    fs.writeFileSync(path.join(localesRoot, 'en', 'core.json'), JSON.stringify({ executionStream: { clusters: { tool: 'Tools' }, status: { running: 'Running' } } }))
    fs.writeFileSync(path.join(localesRoot, 'en', 'settings.json'), JSON.stringify({ blocks: { present: 'Present' } }))
    fs.writeFileSync(path.join(rendererRoot, 'view.jsx'), `
      const t = useSettingsTranslator();
      t('blocks.present');
      t('blocks.missing', { defaultValue: 'Missing label' });
      translateExecutionLabel('clusters.tool', 'Tools');
      translateExecutionLabel('status.running', 'Running');
    `)
    const result = validateRendererTranslationKeys({ rendererRoot, localesRoot })
    assert.equal(result.issues.length, 1)
    assert.equal(result.issues[0].key, 'settings:blocks.missing')
    assert.equal(result.issues[0].defaultValue, 'Missing label')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
