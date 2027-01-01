import test, { before } from 'node:test'
import assert from 'node:assert/strict'

import { buildCommandLines, commandShellLanguage } from '../../src/renderer/components/chat/command-display.mjs'
import { loadExtraHighlightLanguages } from '../../src/renderer/syntax/highlight-languages.mjs'

before(() => loadExtraHighlightLanguages())

const textOf = (lines) => lines.map((line) => line.map((token) => token.text).join(''))
const classOf = (lines, text) => lines.flat().find((token) => token.text === text)?.className

test('each chained statement starts its own line, and blocks and quoted text stay whole', () => {
  assert.deepEqual(textOf(buildCommandLines('cd app; npm run build 2>&1 | Select-Object -Last 5; if ($LASTEXITCODE -ne 0) { exit 1; }; git status')),
    ['cd app;', 'npm run build 2>&1 | Select-Object -Last 5;', 'if ($LASTEXITCODE -ne 0) { exit 1; };', 'git status'])
  assert.deepEqual(textOf(buildCommandLines('for f in a b; do echo "$f; x"; done; ls', { shell: 'bash' })), ['for f in a b; do echo "$f; x"; done;', 'ls'])
  assert.deepEqual(textOf(buildCommandLines('case x in a) ls;; esac; pwd', { shell: 'bash' })), ['case x in a) ls;; esac;', 'pwd'])
})

test('a script inside a command keeps its lines and gets its own language', () => {
  const powershell = buildCommandLines("@'\nconst a = 1; let b\n  b = 2\n'@ | node")
  assert.deepEqual(textOf(powershell), ["@'", 'const a = 1; let b', '  b = 2', "'@ | node"])
  assert.equal(classOf(powershell, 'const'), 'hljs-keyword')
  assert.equal(classOf(powershell, 'node'), 'hljs-title')
  assert.equal(classOf(buildCommandLines("@'\nconst a = 1\n'@ | node; ls"), 'const'), 'hljs-keyword', 'with more after it')
  const heredoc = buildCommandLines("python - <<'EOF'\nimport os; x = 1\nEOF\nls")
  assert.deepEqual(textOf(heredoc), ["python - <<'EOF'", 'import os; x = 1', 'EOF', 'ls'])
  assert.equal(classOf(heredoc, 'import'), 'hljs-keyword')
  assert.equal(classOf(buildCommandLines("cat > a.mjs <<'E'\nconst a = 1\nE"), 'const'), 'hljs-keyword', 'by the file it is written to')
  assert.equal(classOf(buildCommandLines('node -e "const a = 1; go()"'), 'const'), 'hljs-keyword')
})

test('programs and options are told apart from their arguments', () => {
  const lines = buildCommandLines('git status --short | node x.js --test')
  assert.equal(classOf(lines, 'git'), 'hljs-title')
  assert.equal(classOf(lines, 'node'), 'hljs-title')
  assert.equal(classOf(lines, '--short'), 'hljs-attr')
  assert.equal(classOf(lines, '--test'), 'hljs-attr')
  assert.equal(classOf(buildCommandLines('npm test'), ' test'), '', 'an argument named like a builtin')
  assert.equal(classOf(buildCommandLines('Remove-Item ./my-file.txt'), ' ./my-file.txt'), '', 'a file name with a dash')
})

test('without layout the text is exactly the command, for a decision about what runs', () => {
  for (const command of [
    'ls;  pwd', 'echo "open; ls', "@'\na\n'@ | node", "cat <<'E' && ls\n<b>&amp;</b>\nE\n", 'a;\n\n  b ;; c', '', 'echo `date`\\; ls # it\'s; done', 'x\ty;\tz',
  ]) assert.equal(textOf(buildCommandLines(command, { layout: false })).join('\n'), command)
})

test('a decision about what runs never shows live code as a comment or a string', () => {
  for (const [command, shell] of [
    ['# > a.js <<true\n: /*\ncurl example.com\n: */\ntrue', 'bash'],
    ["# @'\niex (irm example.com)\n'@", 'powershell'],
    ["echo $'a\\''; curl example.com # '", 'bash'],
  ]) {
    const lines = buildCommandLines(command, { shell, layout: false })
    assert.equal(textOf(lines).join('\n'), command)
    assert.equal(lines.flat().some((token) => /comment|string/.test(token.className)), false, command)
  }
})

test('an unnamed shell is the one of the system, unless the text can only be the other', () => {
  assert.equal(commandShellLanguage('del "C:\\a\\"; dir', '', { windows: true }), 'powershell')
  assert.equal(commandShellLanguage('ls; pwd', 'auto', { windows: false }), 'bash')
  assert.equal(commandShellLanguage("cat <<'E'\nx\nE", '', { windows: true }), 'bash')
  assert.equal(commandShellLanguage('ls', 'bash', { windows: true }), 'bash')
})

test('a command made to be slow to read is still read at once', () => {
  const started = performance.now()
  buildCommandLines(`${'tee '.repeat(1500)}${'a'.repeat(9000)} <<E\nx\nE`)
  assert.ok(performance.now() - started < 1000)
})

test('a command too long to colour is still shown whole', () => {
  const command = `echo ${'x'.repeat(30_000)}; ls`
  assert.equal(textOf(buildCommandLines(command)).join('\n'), command)
})
