export function isLikelyLongRunningCommand(commandText) {
  const cmd = String(commandText ?? '').trim().toLowerCase()
  if (!cmd) return false
  if (
    /^(npm|pnpm|yarn|bun)\s+(install|i|add|remove|rm|uninstall|ci|update|up|upgrade|rebuild|dedupe|audit|doctor|cache|config|list|ls|outdated|fund|view|info|why|search)\b/.test(cmd)
    || /^(pip|pip3|uv\s+pip|poetry)\s+install\b/.test(cmd)
    || /^(python|python3|py)\s+-m\s+pip\s+install\b/.test(cmd)
    || /^(apt|apt-get|dnf|yum|brew|winget|choco)\s+install\b/.test(cmd)
  ) {
    return false
  }
  const patterns = [
    /^(python|python3|py)\s+-m\s+http\.server(\s|$)/,
    /^(npx\s+(--yes\s+)?|pnpm\s+dlx\s+|yarn\s+dlx\s+|bunx\s+)?http-server(\s|$)/,
    /^(npx\s+(--yes\s+)?|pnpm\s+dlx\s+|yarn\s+dlx\s+|bunx\s+)?live-server(\s|$)/,
    /^(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|start|serve|watch)(\s|$)/,
    /^(next|nuxt|astro)\s+dev(\s|$)/,
    /^(npx\s+(--yes\s+)?|pnpm\s+dlx\s+|yarn\s+dlx\s+|bunx\s+)?vite(\s|$)/,
    /^webpack(-dev-server)?(\s|$)/,
    /^parcel(\s+serve)?(\s|$)/,
    /^tsx?\s+watch(\s|$)/,
    /^nodemon(\s|$)/,
    /\b--watch\b/,
  ]
  return patterns.some((re) => re.test(cmd))
}

// Only plain arguments (port, --bind, --directory), so cmd and PowerShell read the command the same way.
export function isWindowsPythonHttpServerCommand(commandText) {
  const cmd = String(commandText ?? '').trim().toLowerCase()
  if (!cmd || process.platform !== 'win32') return false
  return /^(python|python3|py)\s+-m\s+http\.server(\s+[\w.:=\\/-]+)*$/.test(cmd)
}

// cmd built-ins that PowerShell does not have.
const CMD_ONLY_COMMAND = /^(?:mklink|assoc|ftype|ver|vol)(?:\s|$)/i

/**
 * The one interpreter the auto shell runs a command in, chosen before approval so that the policy reads what will run.
 * Windows: cmd for a cmd-only built-in or a plain background Python server, otherwise PowerShell. Elsewhere: bash.
 */
export function resolveAutoCommandShell(commandText, { background = false, platform = process.platform } = {}) {
  if (platform !== 'win32') return 'bash'
  const cmd = String(commandText ?? '').trim()
  if (CMD_ONLY_COMMAND.test(cmd) || (background && isWindowsPythonHttpServerCommand(cmd))) return 'cmd'
  return 'powershell'
}


