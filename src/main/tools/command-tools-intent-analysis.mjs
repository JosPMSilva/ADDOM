import net from 'node:net'
import { commandArgumentValue, commandProgramName, splitCommandStatements, unquoteToken } from './command-tools-statements.mjs'

export function tokenizeCommandText(commandText) {
  const text = String(commandText ?? '')
  if (!text) return []
  const parts = text.match(/"[^"]*"|'[^']*'|`[^`]*`|\S+/g) || []
  return parts.map((part) => String(part || '').trim()).filter(Boolean)
}

export { unquoteToken }

export function detectPackageManager(commandTextLower) {
  const lower = String(commandTextLower || '').trim()
  if (!lower) return ''
  if (/^(npm|pnpm|yarn|bun)\b/.test(lower)) return lower.split(/\s+/)[0]
  if (/^(pip|pip3)\b/.test(lower) || /^(python|python3|py)\s+-m\s+pip\b/.test(lower) || /^uv\s+pip\b/.test(lower) || /^poetry\b/.test(lower)) return 'python'
  if (/^cargo\b/.test(lower)) return 'cargo'
  if (/^go\b/.test(lower)) return 'go'
  if (/^(bundle|gem)\b/.test(lower)) return 'ruby'
  if (/^(dotnet|nuget)\b/.test(lower)) return 'dotnet'
  if (/^(apt|apt-get|yum|dnf|brew|winget|choco)\b/.test(lower)) return 'system'
  return ''
}

export function looksLikeUrlToken(token) {
  const raw = unquoteToken(token)
  return /^https?:\/\//i.test(raw)
}

function extractHostsFromCommand(commandText) {
  const tokens = String(commandText || '').match(/https?:\/\/[^\s"'\x60<>(){}|;]+/gi) || []
  const hosts = new Set()
  for (const token of tokens) {
    const raw = unquoteToken(token)
    if (!looksLikeUrlToken(raw)) continue
    try {
      const url = new URL(raw)
      if (url.hostname) hosts.add(url.hostname.toLowerCase())
    } catch {
      // best-effort only
    }
  }
  return Array.from(hosts).sort()
}

function isPrivateOrLoopbackIpv4(ipText) {
  const octets = String(ipText || '').trim().split('.').map((v) => Number(v))
  if (octets.length !== 4 || octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return false
  if (octets[0] === 10) return true
  if (octets[0] === 127) return true
  if (octets[0] === 192 && octets[1] === 168) return true
  if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true
  if (octets[0] === 169 && octets[1] === 254) return true
  if (octets[0] === 0) return true
  return false
}

function isPrivateOrLoopbackIpv6(ipText) {
  const value = String(ipText || '').trim().toLowerCase()
  if (!value) return false
  if (value === '::1') return true
  if (value.startsWith('fc') || value.startsWith('fd')) return true
  if (value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb')) return true
  return false
}

export function isPrivateNetworkHost(host = '') {
  const normalizedHost = String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (!normalizedHost) return false
  if (
    normalizedHost === 'localhost'
    || normalizedHost.endsWith('.localhost')
    || normalizedHost === 'host.docker.internal'
    || normalizedHost.endsWith('.internal')
    || normalizedHost === 'metadata.google.internal'
    || normalizedHost === '169.254.169.254'
  ) {
    return true
  }
  const ipVersion = net.isIP(normalizedHost)
  if (ipVersion === 4) return isPrivateOrLoopbackIpv4(normalizedHost)
  if (ipVersion === 6) return isPrivateOrLoopbackIpv6(normalizedHost)
  return false
}

export function isLoopbackNetworkHost(host = '') {
  const normalized = String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (normalized === 'localhost' || normalized.endsWith('.localhost')) return true
  if (net.isIP(normalized) === 4) return normalized.startsWith('127.')
  if (net.isIP(normalized) !== 6) return false
  const compressed = new URL(`http://[${normalized}]`).hostname.slice(1, -1)
  if (compressed === '::1') return true
  return /^::ffff:(?:0:)?7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(compressed)
}

// Inspect command boundaries without treating quoted file content or ordinary
// string arguments as another command. An install after cleanup still needs its
// own install policy even when it is not the first command on the line.
function splitCommandSegments(commandText) {
  const segments = []
  let start = 0
  let quote = ''
  for (let index = 0; index < commandText.length; index += 1) {
    const char = commandText[index]
    if (quote) {
      if ((char === '`' || (quote === '"' && char === '\\')) && index + 1 < commandText.length) { index += 1; continue }
      if (char === quote) {
        if (quote === "'" && commandText[index + 1] === "'") index += 1
        else quote = ''
      }
    } else if (char === '"' || char === "'") quote = char
    else if (char === '`' && index + 1 < commandText.length) index += 1
    else if (/[;&|\r\n]/.test(char)) {
      const segment = commandText.slice(start, index).trim()
      if (segment) segments.push(segment)
      start = index + 1
    }
  }
  const segment = commandText.slice(start).trim()
  if (segment) segments.push(segment)
  return segments
}

export function extractCommandInstallIntent(commandText, { shell = 'auto', invocation = false } = {}) {
  if (!invocation) {
    const intents = splitCommandStatements(commandText, { shell }).flatMap((words) => words.flatMap((word, index) => {
      if (!word.isCommand) return []
      const text = [word.token, ...words.slice(index + 1).map((argument) => argument.part)].join(' ')
      return [extractCommandInstallIntent(text, { shell, invocation: true })]
    })).filter((intent) => intent.isInstallLike)
    if (intents.length) return {
      isInstallLike: true,
      isGlobalOrSystemInstall: intents.some((intent) => intent.isGlobalOrSystemInstall),
      ecosystem: new Set(intents.map((intent) => intent.ecosystem)).size === 1 ? intents[0].ecosystem : 'other',
      packagesHint: [...new Set(intents.flatMap((intent) => intent.packagesHint))].slice(0, 6),
    }
  }
  const raw = String(commandText ?? '').trim()
  const lower = raw.toLowerCase()
  const segments = splitCommandSegments(raw)
  if (segments.length > 1) {
    const installs = segments.map((segment) => extractCommandInstallIntent(segment, { shell, invocation: true })).filter((intent) => intent.isInstallLike)
    if (installs.length > 0) {
      const ecosystems = new Set(installs.map((intent) => intent.ecosystem))
      return {
        isInstallLike: true,
        isGlobalOrSystemInstall: installs.some((intent) => intent.isGlobalOrSystemInstall),
        ecosystem: ecosystems.size === 1 ? installs[0].ecosystem : 'other',
        packagesHint: Array.from(new Set(installs.flatMap((intent) => intent.packagesHint))).slice(0, 6),
      }
    }
  }
  if (!raw) {
    return {
      isInstallLike: false,
      isGlobalOrSystemInstall: false,
      ecosystem: '',
      packagesHint: [],
    }
  }

  const packageManager = detectPackageManager(lower)
  const tokens = tokenizeCommandText(raw).map(unquoteToken)
  let isInstallLike = false
  let isGlobalOrSystemInstall = false
  let ecosystem = ''

  if (/^(npm|pnpm|yarn|bun)\b/.test(lower)) {
    ecosystem = 'npm'
    isInstallLike = /^(npm|pnpm|yarn|bun)\s+(install|i|add|ci)\b/.test(lower)
    isGlobalOrSystemInstall = tokens.some((token) => /^(?:-g|--global)(?:=|$)/i.test(token))
  } else if (/^(pip|pip3)\s+install\b/.test(lower) || /^(python|python3|py)\s+-m\s+pip\s+install\b/.test(lower) || /^uv\s+pip\s+install\b/.test(lower) || /^poetry\s+(add|install)\b/.test(lower)) {
    ecosystem = 'python'
    isInstallLike = true
    isGlobalOrSystemInstall = /^pip3?\s+install\b/.test(lower) && /\s--user\b/.test(lower)
  } else if (/^cargo\s+(add|install)\b/.test(lower)) {
    ecosystem = 'cargo'
    isInstallLike = true
    isGlobalOrSystemInstall = /^cargo\s+install\b/.test(lower)
  } else if (/^go\s+(get|install)\b/.test(lower)) {
    ecosystem = 'go'
    isInstallLike = true
  } else if (/^(bundle\s+install|gem\s+install)\b/.test(lower)) {
    ecosystem = 'ruby'
    isInstallLike = true
    isGlobalOrSystemInstall = /^gem\s+install\b/.test(lower)
  } else if (/^(dotnet\s+add\s+package|nuget\s+install)\b/.test(lower)) {
    ecosystem = 'dotnet'
    isInstallLike = true
  } else if (/^(apt|apt-get|yum|dnf|brew|winget|choco)\s+install\b/.test(lower)) {
    ecosystem = 'other'
    isInstallLike = true
    isGlobalOrSystemInstall = true
  } else if (packageManager === 'system') {
    ecosystem = 'other'
  }

  const packagesHint = []
  if (isInstallLike) {
    for (let i = 0; i < tokens.length; i += 1) {
      const t = String(tokens[i] || '')
      const tl = t.toLowerCase()
      if (tl === 'install' || tl === 'i' || tl === 'add' || tl === 'ci' || tl === 'get' || tl === 'package') {
        for (let j = i + 1; j < tokens.length; j += 1) {
          const candidate = String(tokens[j] || '')
          if (!candidate || candidate.startsWith('-')) continue
          if (looksLikeUrlToken(candidate)) continue
          if (/^[|&;]$/.test(candidate)) break
          packagesHint.push(candidate)
          if (packagesHint.length >= 6) break
        }
        if (packagesHint.length >= 6) break
      }
    }
  }

  return {
    isInstallLike,
    isGlobalOrSystemInstall,
    ecosystem,
    packagesHint: Array.from(new Set(packagesHint)).slice(0, 6),
  }
}

export function extractCommandNetworkIntent(commandText, { shell = 'auto' } = {}) {
  const raw = String(commandText ?? '').trim()
  const lower = raw.toLowerCase()
  if (!raw) {
    return { networkIntent: 'none', hostHints: [], reasons: [] }
  }

  const install = extractCommandInstallIntent(raw)
  const hostHints = extractHostsFromCommand(raw)
  const reasons = []

  // Network diagnostics and package downloads are operations of the invoked
  // program. Quoted report text and arguments to another program are only data.
  const diagnostics = new Set(['nslookup', 'dig', 'host', 'ping', 'ping6', 'tracert', 'traceroute',
    'resolve-dnsname', 'test-netconnection'])
  const pipValueFlags = new Set(['--proxy', '--retries', '--timeout', '--cache-dir', '--cert', '--client-cert', '--log', '--python'])
  const pipSubcommand = args => {
    let index = 0
    while (args[index]?.startsWith('-')) { if (pipValueFlags.has(args[index])) index += 1; index += 1 }
    return args[index]
  }
  const parsedNetwork = splitCommandStatements(raw, { shell }).some(words => words.some((word, index) => {
    if (!word.isCommand) return false
    const program = commandProgramName(commandArgumentValue(word)).replace(/\.(?:exe|cmd|ps1)$/, '')
    const args = words.slice(index + 1).map(commandArgumentValue)
    // PowerShell accepts shortened parameter names; tasklist also supports /S:host.
    // These otherwise read-only lookups contact another machine.
    const remoteParameter = ['get-process', 'gps'].includes(program) ? 'computername'
      : program === 'get-nettcpconnection' ? 'cimsession' : ''
    if (remoteParameter && args.some(arg => {
      const flag = arg.toLowerCase().match(/^[-\u2010-\u2015\u2212](\w+)(?::|$)/)?.[1]
      return flag && remoteParameter.startsWith(flag)
    })) return true
    if (program === 'tasklist' && args.some(arg => /^\/s(?::|$)/i.test(arg))) return true
    if (diagnostics.has(program)) return !(args.length === 1 && /^(?:--help|--version|-h|-V)$/.test(args[0]))
    return (['pip', 'pip3'].includes(program) && pipSubcommand(args) === 'download')
      || (['python', 'python3', 'py'].includes(program) && args[0] === '-m' && args[1] === 'pip' && pipSubcommand(args.slice(2)) === 'download')
  }))
  if (parsedNetwork) return { networkIntent: hostHints.length ? 'external' : 'unknown', hostHints, reasons: ['network_program_invocation'] }

  if (/\b(curl|wget|iwr|irm|ssh|scp)\b/.test(lower) || /\bgh\s+api\b/.test(lower) || /\binvoke-webrequest\b/.test(lower) || /\binvoke-restmethod\b/.test(lower) || /\bstart-bitstransfer\b/.test(lower) || /\bgit\s+(clone|fetch|pull|push|ls-remote)\b/.test(lower)) {
    reasons.push('explicit_network_fetch')
    return {
      networkIntent: hostHints.length > 0 ? 'external' : 'unknown',
      hostHints,
      reasons,
    }
  }

  if (install.isInstallLike) {
    reasons.push('dependency_install')
    return {
      networkIntent: install.isGlobalOrSystemInstall ? 'external' : 'registry_only',
      hostHints,
      reasons,
    }
  }

  if (/\b(npm|pnpm|yarn|bun)\s+(view|info|show|search|ping|outdated|audit)\b/.test(lower) || /(?:^|\s)--registry(?:=|\s)/.test(lower)) {
    return { networkIntent: 'external', hostHints, reasons: ['registry_metadata_request'] }
  }

  if (hostHints.length > 0) {
    reasons.push('url_literal_detected')
    return { networkIntent: 'external', hostHints, reasons }
  }

  return { networkIntent: 'none', hostHints, reasons }
}
