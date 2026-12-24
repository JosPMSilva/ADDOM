import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildRunCommandPolicySummary,
  classifyCommandIntent,
  evaluateRunCommandPolicyDecision,
  extractCommandInstallIntent,
  extractCommandNetworkIntent,
  extractCommandPathRefs,
} from '../../src/main/tools/command-tools-core.mjs'

test('registry metadata and URL-bearing commands are classified as network actions', () => {
  for (const command of [
    'npm view lodash version --registry=https://registry.npmjs.org',
    'npm view express version',
    'pnpm info lodash',
    'yarn info lodash version',
    'npm search lodash',
    'npm ping',
    'node lookup.mjs https://example.com',
    'npm test --registry https://registry.npmjs.org',
    'curl example.com',
    'Invoke-WebRequest https://example.com',
    `node -e "fetch('https://example.com')"`,
    'npm view lodash --registry="https://registry.npmjs.org"',
  ]) {
    assert.equal(classifyCommandIntent(command).commandClass, 'network_fetch_non_install', command)
    assert.notEqual(extractCommandNetworkIntent(command).networkIntent, 'none', command)
  }
  assert.deepEqual(extractCommandNetworkIntent('npm view lodash --registry=https://registry.npmjs.org').hostHints, ['registry.npmjs.org'])
  assert.equal(classifyCommandIntent('npm test').commandClass, 'project_build_test')
})

test('classifyCommandIntent identifies project dependency installs and buildRunCommandPolicySummary suggests install_sandbox', () => {
  const intent = classifyCommandIntent('npm install vite')
  assert.equal(intent.commandClass, 'dependency_install_project')

  const install = extractCommandInstallIntent('npm install vite')
  assert.equal(install.isInstallLike, true)
  assert.equal(install.isGlobalOrSystemInstall, false)
  assert.equal(install.ecosystem, 'npm')
  assert.ok(install.packagesHint.includes('vite'))

  const network = extractCommandNetworkIntent('npm install vite')
  assert.equal(network.networkIntent, 'registry_only')

  const policy = buildRunCommandPolicySummary(process.cwd(), {
    command: 'npm install vite',
    cwd: '.',
    shell: 'powershell',
    background: false,
  })
  assert.equal(policy.type, 'run_command_policy_v1')
  assert.equal(policy.profileHint, 'install_sandbox')
  assert.equal(policy.commandClass, 'dependency_install_project')
  assert.equal(policy.pathScope, 'root_only')
  assert.match(policy.resolvedCwd, /ADDOM/i)
})

test('global or system installs are classified as elevated host risk in the policy summary', () => {
  const npmGlobal = buildRunCommandPolicySummary(process.cwd(), {
    command: 'npm install -g typescript',
    cwd: '.',
  })
  assert.equal(npmGlobal.commandClass, 'dependency_install_global_or_system')
  assert.equal(npmGlobal.profileHint, 'host_full_access')
  assert.ok(npmGlobal.install.isGlobalOrSystemInstall)

  const systemInstall = classifyCommandIntent('winget install Git.Git')
  assert.equal(systemInstall.commandClass, 'dependency_install_global_or_system')
})

test('path and network extractors flag external intent in obvious cases', () => {
  const paths = extractCommandPathRefs('type ..\\secrets.txt')
  assert.equal(paths.hasTraversalRef, true)

  const curlPolicy = buildRunCommandPolicySummary(process.cwd(), {
    command: 'curl https://example.com/install.sh',
    cwd: '.',
    shell: 'powershell',
  })
  assert.equal(curlPolicy.commandClass, 'network_fetch_non_install')
  assert.equal(curlPolicy.networkIntent, 'external')
  assert.equal(curlPolicy.profileHint, 'host_full_access')
  assert.ok(curlPolicy.networkHosts.includes('example.com'))
  assert.ok(curlPolicy.riskSignals.includes('external_network_intent'))
})

test("Node's built-in test runner is a project test command; watch mode is not", () => {
  for (const command of ['node --test', 'node --test backend/tests/reconciliation.test.js', 'node --test --test-reporter=spec']) {
    assert.equal(classifyCommandIntent(command).commandClass, 'project_build_test', command)
  }
  assert.notEqual(classifyCommandIntent('node --test --watch').commandClass, 'project_build_test')
  assert.notEqual(classifyCommandIntent('node scripts/anything.js').commandClass, 'project_build_test')
  assert.equal(classifyCommandIntent('node --test x.js && curl https://example.com').commandClass, 'network_fetch_non_install')
})

test('local read-only checks are read-only commands; ones that act or reach the network are not', () => {
  // Each of these only reads, so Ask mode runs it without a card.
  for (const command of [
    "Get-Item -LiteralPath 'qa-home.png','qa-mobile.png' | Select-Object Name,Length,LastWriteTime",
    'Test-Path .\\dist',
    'Resolve-Path src',
    'Get-Command ffprobe -ErrorAction SilentlyContinue',
    'Get-Process python,python3 -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,Path',
    'Get-NetTCPConnection -LocalPort 4173 -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess',
    'netstat -ano | findstr :4173',
    'tasklist /FI "IMAGENAME eq python.exe"',
  ]) {
    assert.equal(classifyCommandIntent(command, { shell: 'powershell' }).commandClass, 'project_readonly_shell', command)
  }
  for (const command of ['node --check script.js', 'node -c api/leads.js', 'node --check "file with spaces.js"']) {
    assert.equal(classifyCommandIntent(command).commandClass, 'project_build_test', command)
  }
  for (const command of [
    'Get-Process -Id 23424 | Stop-Process',
    'Get-ItemProperty HKLM:\\Software\\x',
    'Get-Item x; Remove-Item x',
    'node --check',
    'node script.js --check',
    'node --check --require ./preload.cjs script.js',
    'node -c -r ./preload.cjs script.js',
    'node --check --import ./preload.mjs script.js',
    'Test-NetConnection 127.0.0.1 -Port 4173',
  ]) {
    assert.ok(!['project_readonly_shell', 'project_build_test'].includes(classifyCommandIntent(command, { shell: 'powershell' }).commandClass), command)
  }
})

test('every part of a command chain must be safe for the chain to be classed as safe', () => {
  assert.equal(classifyCommandIntent('git status; git diff').commandClass, 'project_readonly_shell')
  assert.equal(classifyCommandIntent('mkdir assets && copy a.png assets').commandClass, 'project_mutation')
  assert.equal(classifyCommandIntent('New-Item -ItemType Directory -Path assets').commandClass, 'project_mutation')
  assert.equal(classifyCommandIntent('npm test && npm run lint').commandClass, 'project_build_test')
  assert.equal(classifyCommandIntent('mkdir out; npm run build').commandClass, 'project_build_test')
  assert.equal(classifyCommandIntent('Get-ChildItem | Select-Object Name').commandClass, 'project_readonly_shell')
  for (const command of ['dir; Remove-Item -Recurse -Force src', 'git status; Start-Process x', 'dir | ForEach-Object { Remove-Item $_ }', 'Get-Content $(Remove-Item x)']) {
    assert.ok(!['project_readonly_shell', 'project_mutation', 'project_build_test'].includes(classifyCommandIntent(command).commandClass), command)
  }
})

test('local lookup approvals do not include remote switches, nested commands or command-name prefixes', () => {
  for (const command of [
    'Get-Process -ComputerName remote.example', 'gps -C remote.example',
    'Get-Item x | Get-Process -Computer remote.example', 'tasklist /S remote.example',
    'tasklist /s:remote.example', 'Get-NetTCPConnection -CimSession session',
    'Get-Process \u2013ComputerName remote.example', 'Get-NetTCPConnection \u2014CimSession session',
  ]) {
    const policy = buildRunCommandPolicySummary(process.cwd(), { command, shell: 'powershell' })
    assert.notEqual(policy.networkIntent, 'none', command)
    assert.notEqual(policy.commandClass, 'project_readonly_shell', command)
  }
  for (const command of ['Get-Item-Custom x', 'Get-Process-Custom', 'Get-Item (Write-Output x)']) {
    assert.notEqual(classifyCommandIntent(command, { shell: 'powershell' }).commandClass, 'project_readonly_shell', command)
  }
})

test('Windows switches are not paths and a file name containing route is not a network change', () => {
  for (const command of ['timeout /t 3', 'taskkill /PID 24492 /F', 'cmd /c dir data', 'findstr /s /i /n todo *.js']) {
    const policy = buildRunCommandPolicySummary(process.cwd(), { command, cwd: '.', shell: 'powershell' })
    assert.deepEqual(policy.pathRefs.resolvedExternalPaths, [], command)
    assert.equal(policy.pathScope, 'root_only', command)
  }
  // Off Windows a single-segment /name is a real path (bash/sh, or PowerShell on Unix).
  assert.deepEqual(extractCommandPathRefs('find /etc -maxdepth 1', { shell: 'auto', platform: 'linux' }).rawRefs, ['/etc'])
  assert.deepEqual(extractCommandPathRefs('taskkill /PID 1', { shell: 'auto', platform: 'win32' }).rawRefs, [])
  for (const command of ['node --test backend/tests/reconciliations-route.test.js','npm test -- tests/route.test.js', 'git checkout feature/route']) {
    assert.equal(buildRunCommandPolicySummary(process.cwd(), { command, cwd: '.', shell: 'powershell' }).privilegedHostOperation.detected, false, command)
  }
  for (const command of ['route print', 'route.exe add 10.0.0.0 mask 255.0.0.0 10.0.0.1', 'netsh interface show interface', 'echo x; route delete 0.0.0.0']) {
    assert.equal(buildRunCommandPolicySummary(process.cwd(), { command, cwd: '.', shell: 'powershell' }).privilegedHostOperation.detected, true, command)
  }
})

test('a here-document body is input to its command: read as commands only when a shell runs it', async () => {
  const { hasDeleteInvocation, splitCommandStatements, commandArgumentValue } = await import('../../src/main/tools/command-tools-statements.mjs')
  const linux = { shell: 'bash', platform: 'linux' }
  const written = "cat > notes.md <<'EOF'\nSee /etc/hosts and ../other/file.txt\nrm -rf build\nEOF\nnode check.mjs"
  assert.deepEqual(extractCommandPathRefs(written, linux).rawRefs, ['notes.md', 'check.mjs'])
  assert.equal(hasDeleteInvocation(written, linux), false)
  assert.deepEqual(extractCommandPathRefs('cat <<-EOF > out.txt\n\t/etc/passwd\n\tEOF', linux).rawRefs, ['out.txt'])
  // An unquoted body and a quoted delimiter both end at their delimiter line; later lines are commands again.
  assert.deepEqual(extractCommandPathRefs('tee a.txt <<EOF\n/etc/x\nEOF\ncat /etc/hosts', linux).rawRefs, ['a.txt', '/etc/hosts'])
  // A shell or interpreter runs its here-document, also at the end of a pipe; so may any program not
  // known to only read data (ssh, xargs).
  assert.equal(hasDeleteInvocation('bash <<EOF\nrm -rf /tmp/x\nEOF', linux), true)
  assert.equal(hasDeleteInvocation('cat <<EOF | bash\nrm -rf build\nEOF', linux), true)
  assert.equal(hasDeleteInvocation('cat <<EOF | sudo bash\nrm -rf build\nEOF', linux), true)
  assert.equal(hasDeleteInvocation('ssh host <<EOF\nrm -rf build\nEOF', linux), true)
  assert.deepEqual(extractCommandPathRefs('cat <<EOF | sh\ncat /etc/shadow\nEOF', linux).rawRefs, ['/etc/shadow'])
  assert.deepEqual(extractCommandPathRefs('cat <<EOF | grep x > out.txt\n/etc/x\nEOF', linux).rawRefs, ['out.txt'])
  assert.deepEqual(extractCommandPathRefs('sh <<EOF\ncat /etc/shadow\nEOF', linux).rawRefs, ['/etc/shadow'])
  assert.equal(hasDeleteInvocation("python3 - <<'EOF'\nimport shutil\nshutil.rmtree('build')\nEOF", linux), true)
  // Without its delimiter line, or as a bit shift, << hides nothing.
  assert.equal(hasDeleteInvocation('cat <<EOF\nrm -rf build', linux), true)
  assert.equal(hasDeleteInvocation('echo $((1<<2))\nrm -rf build\n2', linux), true)
  // The shell runs $(...) and `...` while it expands double quotes and an unquoted body, whatever reads it;
  // a quoted delimiter keeps the body literal.
  assert.equal(hasDeleteInvocation('cat <<EOF\n$(rm -rf /outside)\nEOF', linux), true)
  assert.equal(hasDeleteInvocation("cat <<EOF\n'$(rm -rf /outside)'\nEOF", linux), true)
  assert.equal(hasDeleteInvocation('cat <<EOF\n`rm -rf /outside`\nEOF', linux), true)
  assert.equal(hasDeleteInvocation("cat <<'EOF'\n$(rm -rf /outside)\nEOF", linux), false)
  assert.equal(hasDeleteInvocation('cat <<\\EOF\n$(rm -rf /outside)\nEOF', linux), false)
  assert.equal(hasDeleteInvocation('echo "$(rm -rf build)"', linux), true)
  assert.equal(hasDeleteInvocation('echo `rm -rf build`', linux), true)
  assert.equal(hasDeleteInvocation("echo '$(rm -rf build)'", linux), false)
  assert.equal(hasDeleteInvocation('echo "$((1 + 2))"', linux), false)
  // $(( that closes with ) alone is a substitution starting with a subshell; arithmetic still runs what it holds.
  assert.equal(hasDeleteInvocation('cat <<EOF\n$((rm -rf /outside); true)\nEOF', linux), true)
  assert.equal(hasDeleteInvocation('cat <<EOF\n$(( 1 + $(rm -rf /outside) ))\nEOF', linux), true)
  // An unquoted $( inside a word and an escaped backtick inside backticks run commands too.
  assert.equal(hasDeleteInvocation('echo foo$(rm -rf /outside)', linux), true)
  assert.equal(hasDeleteInvocation('echo `echo \\`rm -rf /outside\\``', linux), true)
  // A case pattern's ) cannot be told from the substitution's end, so the command is not read as understood.
  const caseState = { pipeline: 0, unparsed: false }
  splitCommandStatements('cat <<EOF\n$(case a in a) rm -rf /outside ;; esac)\nEOF', { ...linux, state: caseState })
  assert.equal(caseState.unparsed, true)
  // A comment holds no redirection, and nothing in it runs.
  assert.equal(hasDeleteInvocation('cat notes.txt # <<EOF\nrm -rf /outside\nEOF', linux), true)
  assert.equal(hasDeleteInvocation('ls # rm -rf build', linux), false)
  // (( in quotes is text; a redirection with no program in its pipeline is read as commands.
  assert.equal(hasDeleteInvocation('echo "((" ; cat <<EOF\nrm -rf /outside\nEOF', linux), false)
  assert.equal(hasDeleteInvocation("<<'EOF' bash\nrm -rf /outside\nEOF", linux), true)
  // An interpreter's body is its code as written, quotes included.
  const words = splitCommandStatements("python3 <<'EOF'\nos.remove('/etc/hosts')\nEOF", linux).flat()
  assert.equal(commandArgumentValue(words.find((word) => word.token.includes('os.remove'))), "os.remove('/etc/hosts')")
  // A here-string stays a word.
  assert.deepEqual(extractCommandPathRefs('cat <<< /etc/hosts', linux).rawRefs, ['/etc/hosts'])
})

// PowerShell's own parser (Parser.ParseInput, checked 2026-11-24) decides where comments, here-strings and
// subexpressions start; a command hidden behind them keeps its refusal or prompt in every permission mode.
test('PowerShell comments, here-strings, subexpressions and escapes do not hide a command', () => {
  const root = process.cwd()
  const decide = (command, settings = {}) => evaluateRunCommandPolicyDecision(buildRunCommandPolicySummary(root, { command, shell: 'powershell' }), settings).decision
  const full = { hostFullAccessApproved: true }
  for (const command of [
    '# "\nshutdown /s /t 0\n# "',
    '<# " #>\nshutdown /s /t 0',
    '$x = @"\nhello "\n"@\nshutdown /s /t 0\n# "',
    'Write-Output "$(shutdown /s /t 0)"',
    String.raw`Write-Output "a $(Get-Item 'b"c') d $(reg delete HKCU\Software\Test /f)"`,
    '$x = @"\n$(shutdown /s /t 0)\n"@',
    String.raw`r${'`'}m -Recurse -Force C:\Windows`,
    String.raw`i${'`'}ex "Remove-Item C:\Windows"`,
    // An unquoted ( inside a word starts a group that runs, escaped $ or not; a method call's own ( does not.
    String.raw`Write-Output foo(Remove-Item C:\Windows -Recurse)`,
    String.raw`Write-Output ${'`'}$(Remove-Item C:\Windows -Recurse)`,
    String.raw`$x.Foo((Remove-Item C:\Windows -Recurse))`,
  ]) {
    assert.equal(decide(command), 'deny', command)
    assert.equal(decide(command, full), 'deny', command)
  }
  // Literal here-strings, mid-word # and quoted # stay text; a comment after a command is only a comment.
  assert.equal(decide("$x = @'\n$(shutdown /s /t 0)\n'@"), decide('$x = 1'))
  for (const command of ['echo a#b', 'git commit -m "fix #12"', 'Write-Output "Total: $($items.Count)"']) assert.notEqual(decide(command), 'deny', command)
  assert.equal(decide('npm test # run tests'), 'allow')
  // An escape that changes how a word splits, or an unclosed block comment, is not read as understood.
  assert.equal(decide('Write-Output `$(rm x)'), 'require_elevation')
  assert.equal(decide('<# never closed\nshutdown /s /t 0'), 'require_elevation')
})

test('a read-only command is not read-only when it runs code in a word or writes its output to a file', () => {
  const root = process.cwd()
  const commandClass = (command, shell) => buildRunCommandPolicySummary(root, { command, shell }).commandClass
  assert.equal(commandClass('ls `touch pwned`', 'bash'), 'unknown_or_high_risk')
  assert.equal(commandClass('dir a(Remove-Item x)', 'powershell'), 'unknown_or_high_risk')
  assert.equal(commandClass('dir > listing.txt', 'powershell'), 'project_mutation')
  assert.equal(commandClass('ls >> listing.txt', 'bash'), 'project_mutation')
  assert.equal(commandClass('echo "`touch pwned`"', 'bash'), 'unknown_or_high_risk')
  // cmd has no escape inside quotes and no ' quote, so these operators still split the command.
  for (const command of [String.raw`dir "C:\dir\" & del x`, "dir 'a & del x'"]) {
    assert.equal(commandClass(command, 'cmd'), 'unknown_or_high_risk', command)
  }
  assert.equal(commandClass('dir a ^& del x', 'cmd'), 'project_readonly_shell')
  // A filter after a pipe passes the same gate as the first command: code in a word or a script block that
  // does more than compare the piped object makes the chain unknown, and a filter that writes a file is a write.
  for (const [command, shell] of [['dir | select $(node -e "console.log(1)")', 'powershell'], ['ls | more `node -e 1`', 'bash'],
    ['dir | select @{e={ Remove-Item x }}', 'powershell'], ['dir | where { & calc }', 'powershell'], ['dir | ? { & calc }', 'powershell'],
    ['dir | Where-Object { $_.Name -match (Remove-Item x) }', 'powershell'], ['dir | sort { $_.Length; & calc }', 'powershell'],
    // A bare PowerShell group is evaluated as an argument, and a POSIX process substitution runs its command.
    ['dir | select (node -e 1)', 'powershell'], ['dir (node -e 1)', 'powershell'], ['ls | more <(node -e 1)', 'bash'], ['cat <(node -e 1)', 'bash']]) {
    assert.equal(commandClass(command, shell), 'unknown_or_high_risk', command)
  }
  // A block that only tests or compares the piped object runs no command.
  for (const command of ['dir | sort { $_.Length }', 'dir | where { $_.PSIsContainer }', 'dir | Where-Object { -not $_.PSIsContainer -and $_.Length -gt 1MB }']) {
    assert.equal(commandClass(command, 'powershell'), 'project_readonly_shell', command)
  }
  for (const [command, shell] of [['ls | sort -o out.txt', 'bash'], ['ls | sort > out.txt', 'bash'], ['git status > status.txt', 'powershell'],
    ['Get-Process > procs.txt', 'powershell']]) {
    assert.equal(commandClass(command, shell), 'project_mutation', command)
  }
  // Parentheses and backticks inside literal quoted text run nothing.
  for (const [command, shell] of [['dir', 'powershell'], ['dir > $null', 'powershell'], ['ls > /dev/null', 'bash'], ['Get-Content a.txt | Select-String x', 'powershell'],
    [String.raw`git status --short; Get-ChildItem -Force .addom\evidence | Where-Object { $_.Name -match '\.sqlite-(shm|wal)$' } | Select-Object FullName,Length,LastWriteTime | Format-Table -AutoSize`, 'powershell'],
    ['Get-Content a.txt | Select-String -Pattern "f(x)|g;h"', 'powershell'], ['git log --format="%h;%s"', 'bash'], ["ls 'a`b'", 'bash']]) {
    assert.equal(commandClass(command, shell), 'project_readonly_shell', command)
  }
})

test('cmd delayed expansion, volume and device paths and a bare .Delete() are not read as project files', () => {
  const root = process.cwd()
  const decide = (command) => evaluateRunCommandPolicyDecision(buildRunCommandPolicySummary(root, { command, shell: 'powershell' }), {}).decision
  for (const command of [
    'cmd /v:on /c "set X=%USERPROFILE% && rmdir /s /q !X!"',
    String.raw`Remove-Item -Recurse -Force "\\?\Volume{00000000-0000-0000-0000-000000000000}\Users"`,
    String.raw`Remove-Item -Recurse -Force "\\.\GLOBALROOT\Device\HarddiskVolume1\Windows"`,
    String.raw`(Get-Item C:\Users\example\Documents\test.txt).Delete()`,
  ]) assert.equal(decide(command), 'require_elevation', command)
})

// rev-list only reads history; a chain or a redirect around it is judged as a whole, and git
// commands that change the repo still ask.
test('git rev-list is a read-only command; chained, redirected and mutating git commands are not', async () => {
  const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
  const { resolveToolApprovalPromptDecision } = await import('../../src/main/chat/tool-approval-rules.mjs')
  const root = process.cwd()
  const askAction = async (command) => {
    const toolInput = { command, shell: 'powershell' }
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName: 'run_command', toolInput, projectFolder: root, permissionMode: 'ask' })
    return resolveToolApprovalPromptDecision({ toolName: 'run_command', projectFolder: root, permissionMode: 'ask', approvalPolicy, toolInput }).action
  }
  for (const command of ['git rev-list --count HEAD', 'git -C . rev-list --count HEAD', 'git --no-pager rev-list --count HEAD', 'git --no-pager -C . rev-list --count HEAD']) {
    assert.equal(classifyCommandIntent(command, { shell: 'powershell' }).commandClass, 'project_readonly_shell', command)
    assert.equal(await askAction(command), 'approve', command)
  }
  // A redirect writes a project file: a project change, like any other (Ask runs those without a card).
  assert.equal(classifyCommandIntent('git rev-list --count HEAD > out.txt', { shell: 'powershell' }).commandClass, 'project_mutation')
  for (const command of ['git rev-list --count HEAD; Remove-Item x', 'git rev-list --count HEAD && git push', 'git commit -m x', 'git push', 'git reset --hard HEAD~1']) {
    assert.notEqual(classifyCommandIntent(command, { shell: 'powershell' }).commandClass, 'project_readonly_shell', command)
    assert.equal(await askAction(command), 'prompt', command)
  }
})

test('project searches run as read-only commands, alone and in a chain', () => {
  for (const command of [
    "Select-String -Path src/a.ts,src/b.ts -Pattern 'fetch|import'", "sls 'fetch' src/a.ts", 'git grep -n Output src', 'git ls-files -o', 'git blame src/a.ts',
    "rg -n 'a{2,3}' src", "rg --pre-glob '*.pdf' foo", 'git log --oneline -5',
    "git status --short; git diff --stat; Select-String -Path src/a.ts -Pattern 'https?://|@import'",
  ]) for (const shell of ['powershell', 'bash']) {
    assert.equal(classifyCommandIntent(command, { shell }).commandClass, 'project_readonly_shell', `${shell}: ${command}`)
  }
  assert.equal(classifyCommandIntent("Select-String -Path src/a.ts -Pattern 'x' > found.txt").commandClass, 'project_mutation')
})

test('a search or Git command that can start a program or write a file is not read-only, however the option is written', () => {
  for (const command of [
    'rg --pre tool foo', 'rg --pre=tool foo src', "rg --pr''e tool foo", 'rg \\--pre tool foo', "rg $'--pre' tool foo", 'rg {--pre,tool} foo', 'rg --{p,x}re tool foo',
    'rg --hostname-bin tool foo', 'ls | rg --pre=tool foo',
    'git diff --output=out.txt', 'git diff --outp=out.txt', "git log --ou''tput out.txt", 'git show {--output=out.txt,HEAD}', 'git status; git log --output out.txt',
    'git grep -O foo', 'git grep -nOtool foo', 'git grep --open-files-in-pager=tool foo',
  ]) for (const shell of ['powershell', 'bash', 'cmd']) {
    assert.equal(classifyCommandIntent(command, { shell }).commandClass, 'unknown_or_high_risk', `${shell}: ${command}`)
  }
})
