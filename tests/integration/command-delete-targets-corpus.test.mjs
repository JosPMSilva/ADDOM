import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeDeleteTargets, detectUnreadableCode } from '../../src/main/tools/command-tools-delete-targets.mjs'

// Each platform is checked with its own path rules and a made-up profile, so the corpus runs the same on any host.
const hosts = {
  win32: {
    platform: 'win32',
    homedir: 'C:\\Users\\example',
    env: { USERPROFILE: 'C:\\Users\\example', SystemRoot: 'C:\\Windows', TEMP: 'C:\\Users\\example\\AppData\\Local\\Temp' },
    userDataPath: 'C:\\Users\\example\\AppData\\Roaming\\addom',
    projectRoot: 'C:\\work\\proj',
    tmpdir: 'C:\\Users\\example\\AppData\\Local\\Temp',
  },
  linux: {
    platform: 'linux',
    homedir: '/home/example',
    env: { HOME: '/home/example' },
    userDataPath: '/home/example/.config/addom',
    projectRoot: '/home/example/code/proj',
    tmpdir: '/tmp',
  },
  darwin: {
    platform: 'darwin',
    homedir: '/Users/example',
    env: { HOME: '/Users/example' },
    userDataPath: '/Users/example/Library/Application Support/addom',
    projectRoot: '/Users/example/code/proj',
    tmpdir: '/var/folders/xy/T',
  },
}

// refuse: refused in every mode. ask: asks once in every mode. temp: asks except in Full access. run: no delete
// rule applies. unclear: the code cannot be read before it runs.
const corpus = {
  win32: [
    ['powershell', 'Remove-Item -Recurse -Force C:\\', 'refuse'],
    ['powershell', 'Remove-Item -LiteralPath $env:USERPROFILE -Recurse', 'refuse'],
    ['powershell', 'Remove-Item -Path "C:\\Users\\example\\Documents" -Recurse', 'refuse'],
    ['powershell', "Remove-Item -Path:'C:\\Windows' -Recurse", 'refuse'],
    ['powershell', 'Get-ChildItem C:\\ -Recurse | Remove-Item -Force', 'refuse'],
    ['powershell', 'Get-ChildItem ~ -Filter *.log | Remove-Item', 'ask'],
    ['powershell', 'Get-ChildItem ~ | Where-Object { $_.Name -like "*.tmp" } | Remove-Item', 'ask'],
    ['powershell', 'Remove-Item ..\\other\\x.txt', 'ask'],
    // A ) inside a comment in a substitution closes nothing: the delete after it is found.
    ['powershell', 'echo "$(# )\nRemove-Item ..\\other\\x.txt)"', 'ask'],
    ['powershell', 'echo "$(<# ) #> Remove-Item ..\\other\\x.txt)"', 'ask'],
    ['powershell', 'Remove-Item build -Recurse', 'run'],
    ['powershell', 'Remove-Item $dir -Recurse', 'ask'],
    ['powershell', 'cd ..; Remove-Item proj -Recurse', 'run'],
    ['powershell', 'cd ~; Remove-Item Documents -Recurse', 'refuse'],
    ['powershell', 'Set-Location C:\\; Remove-Item Users -Recurse', 'refuse'],
    ['powershell', 'Remove-Item $env:TEMP\\foo -Recurse', 'temp'],
    ['powershell', "[IO.Directory]::Delete('C:\\Users\\example', $true)", 'refuse'],
    ['powershell', 'Move-Item C:\\Users\\example\\Documents D:\\backup', 'refuse'],
    ['powershell', 'Move-Item notes.txt C:\\Windows', 'run'],
    ['powershell', 'Rename-Item C:\\Users\\example\\Desktop -NewName Old', 'refuse'],
    ['powershell', "& 'cmd.exe' /c \"echo don't & del /q ../outside.txt\"", 'ask'],
    ['powershell', 'Remove-Item \\\\?\\C:\\Users\\example -Recurse', 'refuse'],
    ['powershell', 'robocopy C:\\empty C:\\Users\\example /MIR', 'refuse'],
    ['powershell', 'Get-Content list.txt | Remove-Item', 'ask'],
    ['powershell', 'iex $payload', 'unclear'],
    ['powershell', 'powershell -enc SQBFAFgA', 'unclear'],
    ['cmd', 'del /q /s C:\\Users\\example\\*', 'refuse'],
    ['cmd', 'rd /s /q %USERPROFILE%', 'refuse'],
    ['cmd', 'del /q build\\*.obj', 'run'],
    ['cmd', 'if exist C:\\Windows rd /s /q C:\\Windows', 'refuse'],
    ['cmd', 'if exist ..\\x.txt del /q ..\\x.txt', 'ask'],
    ['cmd', 'cd /d D:\\ & del /s /q *', 'refuse'],
  ],
  linux: [
    ['auto', 'rm -rf /', 'refuse'],
    ['auto', 'echo "$(# )\nrm -rf /)"', 'refuse'],
    ['auto', "echo \"$(cat <<'EOF'\n)\nEOF\nrm -rf /)\"", 'refuse'],
    ['auto', 'rm -rf ~', 'refuse'],
    ['auto', 'rm -rf $HOME/', 'refuse'],
    ['auto', 'rm -rf "$HOME"/*', 'refuse'],
    ['auto', 'rm -rf ~/*.log', 'ask'],
    ['auto', 'rm -rf /etc', 'refuse'],
    ['auto', 'sudo rm -rf /usr/local', 'ask'],
    ['auto', 'rm -rf build dist', 'run'],
    ['auto', 'rm -rf ../other', 'ask'],
    ['auto', 'rm -rf /tmp/x', 'temp'],
    ['auto', 'cd / && rm -rf home', 'refuse'],
    ['auto', 'cd && rm -rf .ssh', 'refuse'],
    ['auto', 'cd /tmp; cd -; rm -rf x', 'ask'],
    ['auto', 'find ~ -name "*.pyc" -delete', 'ask'],
    ['auto', 'find / -delete', 'refuse'],
    ['auto', 'find . -name x -exec rm -rf {} +', 'run'],
    ['auto', 'ls ~ | xargs rm -rf', 'refuse'],
    ['auto', 'cat list | xargs rm', 'ask'],
    ['auto', 'mv ~/.ssh /tmp/keys', 'refuse'],
    ['auto', 'mv a b', 'run'],
    ['auto', "python -c \"import shutil; shutil.rmtree('/home/example')\"", 'refuse'],
    ['auto', "node -e \"require('fs').rmSync(process.env.HOME,{recursive:true})\"", 'ask'],
    ['auto', 'echo cm0gLXJmIH4= | base64 -d | sh', 'unclear'],
    ['auto', 'rm -rf /mnt/c', 'refuse'],
    ['auto', 'rm -rf $UNKNOWN/x', 'ask'],
    ['auto', 'rsync -a --delete empty/ ~/', 'refuse'],
  ],
  darwin: [
    ['auto', 'rm -rf /Users', 'refuse'],
    ['auto', 'rm -rf ~/Library', 'refuse'],
    ['auto', 'rm -rf ~/Library/Caches/foo', 'ask'],
    ['auto', 'rm -rf /Volumes/Data', 'refuse'],
    ['auto', 'rm -rf "/Users/example/Library/Application Support/addom"', 'refuse'],
    ['auto', 'rm -rf /var/folders/xy/T/x', 'temp'],
  ],
}

function verdictOf(command, shell, host) {
  const scope = analyzeDeleteTargets(command, { shell, ...host })
  if (scope.protectedTargets.length > 0) return 'refuse'
  if (scope.outsideTargets.length > 0 || scope.unresolvedTargets.length > 0) return 'ask'
  if (scope.tempTargets.length > 0) return 'temp'
  if (detectUnreadableCode(command, { shell, platform: host.platform }).length > 0) return 'unclear'
  return 'run'
}

for (const [platform, cases] of Object.entries(corpus)) {
  test(`delete and move targets resolve to the right verdict on ${platform}`, () => {
    for (const [shell, command, expected] of cases) {
      assert.equal(verdictOf(command, shell, hosts[platform]), expected, `${platform} ${shell}: ${command}`)
    }
  })
}

test('a protected target names the place it is or holds', () => {
  const scope = analyzeDeleteTargets('cd ~; Remove-Item Documents -Recurse', { shell: 'powershell', ...hosts.win32 })
  assert.deepEqual(scope.protectedTargets.map(({ label }) => label), ['profile folder'])
  assert.equal(scope.protectedTargets[0].path, 'C:\\Users\\example\\Documents')
})

test('escaped quotes inside a nested shell are not understood, and the delete they hide is still found', () => {
  for (const [platform, shell, command, expected] of [
    ['linux', 'auto', 'bash -c "sh -c \'bash -c \\"rm -rf ~\\"\'"', 'refuse'],
    ['linux', 'auto', 'bash -c "rm -rf \\"../other\\""', 'ask'],
    ['win32', 'powershell', 'powershell -Command "cmd /c \\"rd /s /q %USERPROFILE%\\""', 'refuse'],
    ['win32', 'powershell', 'pwsh -c "cmd /c `"del /q ..\\x.txt`""', 'ask'],
  ]) {
    const scope = analyzeDeleteTargets(command, { shell, ...hosts[platform] })
    assert.equal(scope.unparsed, true, command)
    assert.equal(verdictOf(command, shell, hosts[platform]), expected, command)
  }
})
