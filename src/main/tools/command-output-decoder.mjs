import path from 'node:path'
import { isUtf8 } from 'node:buffer'
import { StringDecoder } from 'node:string_decoder'
import { spawnCommandProcess } from './command-process.mjs'
import { createSanitizedChildProcessEnv } from './process-environment-policy.mjs'

let windowsOemEncodingPromise = null

// GetOEMCP reports the operating system's actual OEM page, unlike culture-based
// guesses. The probe emits ASCII JSON and a base64 UTF16 mapping, so decoding its
// result does not depend on the very code page we are trying to identify.
function probeWindowsOemEncoding() {
  const script = `$ErrorActionPreference='Stop'; Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class AddomOemEncoding { [DllImport("kernel32.dll")] public static extern uint GetOEMCP(); }';
    $page=[int][AddomOemEncoding]::GetOEMCP(); $encoding=[Text.Encoding]::GetEncoding($page); $table=$null;
    if($encoding.IsSingleByte) { $table=[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($encoding.GetString([byte[]](0..255)))) };
    @{codePage=$page;webName=$encoding.WebName;singleByteTable=$table} | ConvertTo-Json -Compress`
  return new Promise((resolve) => {
    const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    let child
    try {
      child = spawnCommandProcess(executable, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
        windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: createSanitizedChildProcessEnv(),
      })
    } catch { resolve(null); return }
    let output = ''
    const timer = setTimeout(() => { child.kill(); resolve(null) }, 10_000)
    child.stdout.on('data', (chunk) => { if (output.length < 4096) output += chunk.toString('ascii') })
    child.stderr.resume()
    child.once('error', () => { clearTimeout(timer); resolve(null) })
    child.once('close', (code) => {
      clearTimeout(timer)
      try {
        const value = JSON.parse(output.trim())
        if (code !== 0 || !Number.isInteger(value.codePage) || value.codePage < 1 || value.codePage > 65535) return resolve(null)
        const singleByteChars = typeof value.singleByteTable === 'string' ? Buffer.from(value.singleByteTable, 'base64').toString('utf16le') : ''
        resolve({ codePage: value.codePage, webName: String(value.webName || ''), ...(singleByteChars.length === 256 ? { singleByteChars } : {}) })
      } catch { resolve(null) }
    })
  })
}

export async function readWindowsOemEncoding() {
  if (process.platform !== 'win32') return null
  if (!windowsOemEncodingPromise) windowsOemEncodingPromise = probeWindowsOemEncoding().then((encoding) => {
    if (!encoding) windowsOemEncodingPromise = null // A transient probe failure must not persist for the whole session.
    return encoding
  })
  return windowsOemEncodingPromise
}

function utf8SequenceLength(bytes, index) {
  const first = bytes[index]
  const width = first >= 0xc2 && first <= 0xdf ? 2 : first >= 0xe0 && first <= 0xef ? 3 : first >= 0xf0 && first <= 0xf4 ? 4 : 0
  if (!width) return 0
  const available = Math.min(width, bytes.length - index)
  for (let part = 1; part < available; part += 1) {
    const byte = bytes[index + part]
    if (byte < 0x80 || byte > 0xbf) return 0
    if (part === 1 && ((first === 0xe0 && byte < 0xa0) || (first === 0xed && byte > 0x9f)
      || (first === 0xf0 && byte < 0x90) || (first === 0xf4 && byte > 0x8f))) return 0
  }
  return available < width ? -1 : width
}

function fallbackCodec(encoding) {
  if (typeof encoding?.singleByteChars === 'string' && encoding.singleByteChars.length === 256) return { table: encoding.singleByteChars }
  if (encoding?.codePage === 65001 || !encoding?.webName) return null
  try { return { decoder: new TextDecoder(encoding.webName, { fatal: true }) } } catch { return null }
}

// CMD builtins emit OEM bytes while programs such as Node emit UTF8. Prefer
// valid UTF8 sequences, holding incomplete characters across chunks; only an
// invalid sequence uses the observed OEM page. Never switch the entire stream.
export function createCommandOutputDecoder(encoding = null) {
  const fallback = fallbackCodec(encoding)
  if (!fallback) return new StringDecoder('utf8')
  let pending = Buffer.alloc(0)
  const decode = (chunk, final) => {
    const input = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk ?? ''), 'utf8')
    const bytes = pending.length ? Buffer.concat([pending, input]) : input
    pending = Buffer.alloc(0)
    if (isUtf8(bytes)) return bytes.toString('utf8')
    const parts = []
    let index = 0
    while (index < bytes.length) {
      if (bytes[index] < 0x80) {
        const start = index++
        while (index < bytes.length && bytes[index] < 0x80) index += 1
        parts.push(bytes.subarray(start, index).toString('ascii'))
        continue
      }
      const utf8Length = utf8SequenceLength(bytes, index)
      if (utf8Length === -1 && !final) { pending = Buffer.from(bytes.subarray(index)); break }
      if (utf8Length > 0) {
        parts.push(bytes.subarray(index, index + utf8Length).toString('utf8'))
        index += utf8Length
        continue
      }
      if (fallback.table) { parts.push(fallback.table[bytes[index++]]); continue }
      try { parts.push(fallback.decoder.decode(bytes.subarray(index, index + 1))); index += 1; continue } catch { /* Try a double-byte OEM character. */ }
      if (index + 1 >= bytes.length && !final) { pending = Buffer.from(bytes.subarray(index)); break }
      try { parts.push(fallback.decoder.decode(bytes.subarray(index, index + 2))); index += 2 } catch { parts.push('\uFFFD'); index += 1 }
    }
    return parts.join('')
  }
  return { write: (chunk) => decode(chunk, false), end: (chunk = Buffer.alloc(0)) => decode(chunk, true) }
}

export async function createCommandOutputDecoders(shellLabel) {
  const encoding = process.platform === 'win32' && shellLabel === 'cmd' ? await readWindowsOemEncoding() : null
  return { stdout: createCommandOutputDecoder(encoding), stderr: createCommandOutputDecoder(encoding) }
}
