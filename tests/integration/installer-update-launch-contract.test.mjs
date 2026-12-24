import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

test('installer launches the installed executable directly after install', () => {
  const source = fs.readFileSync(path.resolve('build/installer.nsh'), 'utf8')

  assert.match(source, /!macro customInstall[\s\S]*StrCpy \$launchLink "\$appExe"[\s\S]*!macroend/)
  // The finish page's "open now" launches that executable, never a shortcut.
  const launches = source.match(/ExecShellAsUser\} [^\r\n]*/g) || []
  assert.ok(launches.length > 0)
  for (const launch of launches) assert.match(launch, /ExecShellAsUser\} \$0 "\$launchLink" "open" "\$1"$/)
})

test('installer finish page names the product only in its heading', () => {
  const source = fs.readFileSync(path.resolve('build/installer.nsh'), 'utf8')

  assert.match(source, /!macro customFinishPage[\s\S]*!define MUI_FINISHPAGE_TEXT "\$\(addomFinishText\)"[\s\S]*!insertmacro MUI_PAGE_FINISH[\s\S]*!macroend/)
  assert.match(source, /!define MUI_FINISHPAGE_RUN_TEXT "\$\(addomFinishRun\)"/)
  for (const id of ['addomFinishText', 'addomFinishRun']) {
    const strings = source.match(new RegExp(`LangString ${id} \\d+ "[^"\\n]*"`, 'g')) || []
    assert.equal(strings.length, 26, id)
    for (const line of strings) assert.doesNotMatch(line, /ADDOM|NameDA/)
  }
})
