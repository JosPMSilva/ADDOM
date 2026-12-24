const POWERSHELL_UTF8_OUTPUT_PREAMBLE = 'try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding } catch { $null = $_ }'

export function powershellCommandWithNativeExit(command, { encoded = false } = {}) {
  // -Command folds native failures into exit 1. Resolve only a final simple
  // executable command; a trailing cmdlet/pipeline must keep PowerShell status.
  // EncodedCommand preserves the script's exact source in MyInvocation. Parse the
  // original slice without embedding a second encoded copy in the Windows argv.
  // Plain -Command retains its separately encoded parser input for CLI quoting.
  const parserInput = encoded
    ? `$MyInvocation.MyCommand.Definition.Substring(${POWERSHELL_UTF8_OUTPUT_PREAMBLE.length + 1}, ${String(command).length})`
    : `[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(String(command), 'utf8').toString('base64')}'))`
  // Output is decoded as UTF-8; Windows PowerShell otherwise writes the OEM code page,
  // which garbles accented text such as localized error messages.
  // The exit code goes through the host: `exit` ends the pipeline at once and drops objects
  // PowerShell still holds to size a table, so `Get-ChildItem | Select-Object Name` printed nothing.
  return `${POWERSHELL_UTF8_OUTPUT_PREAMBLE}\n${command}\n` + [
    '$addomCommandSucceeded = $?',
    '$addomNativeExitCode = $LASTEXITCODE',
    '$addomExitCode = 0',
    'if (-not $addomCommandSucceeded) {',
    '$addomExitCode = 1',
    `$addomCommandAst = [System.Management.Automation.Language.Parser]::ParseInput(${parserInput}, [ref]$null, [ref]$null)`,
    '$addomLastStatement = $addomCommandAst.EndBlock.Statements[-1]',
    'if ($addomLastStatement -is [System.Management.Automation.Language.PipelineAst] -and $addomLastStatement.PipelineElements.Count -eq 1 -and $addomLastStatement.PipelineElements[0] -is [System.Management.Automation.Language.CommandAst]) {',
    '  $addomCommandName = $addomLastStatement.PipelineElements[0].GetCommandName()',
    '  if ($addomCommandName) {',
    '    $addomResolvedCommand = $ExecutionContext.InvokeCommand.GetCommand($addomCommandName, [System.Management.Automation.CommandTypes]::All)',
    '    if ($addomResolvedCommand -is [System.Management.Automation.AliasInfo]) { $addomResolvedCommand = $addomResolvedCommand.ResolvedCommand }',
    '    if ($addomResolvedCommand -is [System.Management.Automation.ApplicationInfo] -and $null -ne $addomNativeExitCode) { $addomExitCode = $addomNativeExitCode }',
    '  }',
    '}',
    '}',
    '$host.SetShouldExit($addomExitCode)',
  ].join('\n')
}

// -EncodedCommand leaves stdout/native stderr alone, but PowerShell's own host
// serializes its diagnostic stream as CLIXML. Classify the stream attribute, never
// localized error prose. This decoder handles the CLI's bounded S/Obj records only.
const MARKER = '#< CLIXML'
const decode = text => text.replace(/&(?:lt|gt|amp|quot|apos);|&#(?:x[0-9a-f]+|[0-9]+);/gi, entity => {
  const names = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'" }
  if (names[entity]) return names[entity]
  const value = entity.startsWith('&#x') ? parseInt(entity.slice(3), 16) : Number(entity.slice(2, -1))
  return Number.isInteger(value) && value <= 0x10ffff ? String.fromCodePoint(value) : entity
}).replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))

export function createPowerShellErrorStreamDecoder() {
  let pending = '', xml = false, hasErrors = false, skipping = ''
  function consume(final = false) {
    let output = ''
    while (pending) {
      if (skipping) {
        const end = pending.indexOf(skipping)
        if (end < 0) { pending = final ? '' : pending.slice(-(skipping.length - 1)); break }
        pending = pending.slice(end + skipping.length); skipping = ''; continue
      }
      if (!xml) {
        const marker = pending.indexOf(MARKER)
        if (marker < 0) {
          const keep = final ? 0 : Math.min(MARKER.length - 1, pending.length)
          output += pending.slice(0, pending.length - keep); pending = pending.slice(pending.length - keep)
          break
        }
        output += pending.slice(0, marker); pending = pending.slice(marker + MARKER.length); xml = true
      }
      pending = pending.replace(/^\s+/, '')
      if (!pending) break
      if (pending.startsWith('<Objs ')) {
        const end = pending.indexOf('>'); if (end < 0) break
        pending = pending.slice(end + 1); continue
      }
      if (pending.startsWith('</Objs>')) { pending = pending.slice(7); xml = false; continue }
      const head = pending.match(/^<(S|Obj)\b([^>]*)>/)
      if (!head) {
        if (pending.length < 12 && !final) break
        // Native stderr can be interleaved with the host's serialized stream.
        const end = pending.indexOf('<', 1)
        if (end < 0 && !final) break
        const length = end < 0 ? pending.length : end
        output += pending.slice(0, length); pending = pending.slice(length); continue
      }
      const stream = head[2].match(/\bS="([^"]+)"/)?.[1]?.toLowerCase()
      if (stream === 'error') hasErrors = true
      let end = -1
      if (head[1] === 'S') end = pending.indexOf('</S>') + 4
      else {
        let depth = 0
        for (const match of pending.matchAll(/<Obj\b[^>]*>|<\/Obj>/g)) {
          depth += match[0].startsWith('</') ? -1 : match[0].endsWith('/>') ? 0 : 1
          if (depth === 0) { end = match.index + match[0].length; break }
        }
      }
      if (end <= head[0].length) {
        if (pending.length > 1_048_576) {
          output += decode(pending.slice(head[0].length, head[0].length + 8000)) + '\n[PowerShell diagnostic truncated]\n'
          skipping = head[1] === 'S' ? '</S>' : '</Obj>'
          pending = pending.slice(-(skipping.length - 1))
        }
        break
      }
      const record = pending.slice(0, end); pending = pending.slice(end)
      if (head[1] === 'S') output += decode(record.slice(head[0].length, -4))
      else if (stream !== 'progress') {
        const text = record.match(/<ToString>([\s\S]*?)<\/ToString>/)?.[1]
        if (text) output += decode(text) + '\n'
      }
    }
    if (pending.length > 1_048_576) { output += pending.slice(0, 8000) + '\n[PowerShell diagnostic truncated]\n'; pending = '' }
    if (final && pending) { output += pending; pending = '' }
    return output
  }
  return { write(text) { pending += text; return consume() }, end() { return consume(true) },
    get hasErrors() { return hasErrors } }
}

export function powerShellFailure(code, hasErrors, output, shell) {
  if (!hasErrors) return null
  return Object.assign(new Error(`PowerShell reported shell errors (process exit code ${code}, ${shell}).\n\n${output}`),
    { code: 'powershell_error_stream', category: 'execution_error', shellErrorStream: true, exitCode: code })
}


export function normalizeShellErrorFacts(value) {
  return value?.source === 'powershell_clixml' && value.errorStream === true
    ? { source: 'powershell_clixml', errorStream: true,
      ...(Number.isInteger(value.exitCode) ? { exitCode: value.exitCode } : {}) } : null
}
