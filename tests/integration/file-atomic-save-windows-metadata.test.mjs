import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { saveFileBytesAtomically } from '../../src/main/ipc-handlers/file-atomic-save.mjs'

const ps = code => execFileSync(path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
  ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; ${code}`], { encoding: 'utf8', windowsHide: true }).trim()
const literal = value => `'${value.replaceAll("'", "''")}'`

test('Windows saves preserve explicit DACLs and Hidden; read-only files stay unchanged', { skip: process.platform !== 'win32' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-save-metadata-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, "private's.txt")
  const p = literal(file)
  fs.writeFileSync(file, 'a much longer original')
  fs.writeFileSync(`${file}:review-data`, 'keep this named stream')
  ps(`$p=${p}; $acl=[IO.File]::GetAccessControl($p); $acl.SetAccessRuleProtection($true,$false);
    $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User;
    $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','Allow'));
    [IO.File]::SetAccessControl($p,$acl); [IO.File]::SetAttributes($p,[IO.FileAttributes]::Hidden);
    [IO.File]::SetCreationTimeUtc($p,[DateTime]'2001-01-01')`)
  const before = ps(`[IO.File]::GetAccessControl(${p}).GetSecurityDescriptorSddlForm('All')`)
  await saveFileBytesAtomically(file, Buffer.from('new'))
  assert.equal(ps(`[IO.File]::GetAccessControl(${p}).GetSecurityDescriptorSddlForm('All')`), before)
  assert.match(ps(`[IO.File]::GetAttributes(${p}).ToString()`), /Hidden/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'new')
  assert.equal(fs.readFileSync(`${file}:review-data`, 'utf8'), 'keep this named stream')
  assert.equal(ps(`[IO.File]::GetCreationTimeUtc(${p}).ToString('yyyy-MM-dd')`), '2001-01-01')
  ps(`[IO.File]::SetAttributes(${p},[IO.FileAttributes]::ReadOnly)`)
  try {
    await assert.rejects(saveFileBytesAtomically(file, Buffer.from('forbidden')))
    assert.equal(fs.readFileSync(file, 'utf8'), 'new')
  } finally { ps(`[IO.File]::SetAttributes(${p},[IO.FileAttributes]::Normal)`) }
})
