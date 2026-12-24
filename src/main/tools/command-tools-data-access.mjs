import path from 'node:path'
import { addomDataPathForms, isAddomDataPath, resolveAddomDataGuard } from './addom-data-paths.mjs'
import { extractCommandPathRefs, innerQuotedValues } from './command-tools-path-refs.mjs'
import { commandPathWords } from './command-tools-path-variables.mjs'
import { extractShellWriteTargets } from './command-tools-shell-writes.mjs'
import { expandPathVariables, findProtectedPlace, resolveTargetPath } from './protected-paths.mjs'
import { commandProgramName, invokedVerb, splitCommandStatements } from './command-tools-statements.mjs'

export const VAULT_SHELL_REFUSAL_HINT = "ADDOM's saved-keys vault is protected. Shell commands cannot read or change it in any permission mode."
export const DATA_SHELL_CONSENT_HINT = "This shell command accesses ADDOM's data folder. Reads of logs/settings and writes require approval in Ask and Autonomy."

function contentTraversalRefs(command, shell) {
  const statements = splitCommandStatements(command, { shell })
  const invocations = statements.flatMap(words => words.flatMap((word, index) => {
    const program = commandProgramName(invokedVerb(word, index, words)).replace(/\.exe$/, '')
    return program ? [{ program, pipeline: word.pipeline }] : []
  }))
  const readers = new Set(['get-content', 'gc', 'cat', 'type', 'select-string', 'sls'])
  const readPipelines = new Set(invocations.filter(call => readers.has(call.program)).map(call => call.pipeline))
  const enumerators = new Set(['get-childitem', 'gci', 'ls', 'dir', 'find'])
  const contentTools = new Set(['rg', 'grep', 'select-string', 'sls', 'copy-item', 'cpi', 'copy', 'cp', 'xcopy', 'robocopy', 'rsync', 'tar', 'zip', '7z', '7za', 'compress-archive'])
  const traversals = new Set(invocations.filter(call => contentTools.has(call.program)
    || (enumerators.has(call.program) && readPipelines.has(call.pipeline))).map(call => call.pipeline))
  return new Set(commandPathWords(statements).filter(word => traversals.has(word.pipeline))
    .flatMap(word => [word.token, ...innerQuotedValues(word.part)]))
}

function withoutStream(token) {
  if (process.platform !== 'win32') return token
  const match = token.match(/^(.*):(?:\$DATA|[^\\/:]+(?::\$DATA)?)$/i)
  if (!match || !(/[\\/.]/.test(match[1]) || /^\$env:[\w]+$|^%[\w]+%$/i.test(match[1]))) return token
  return match[1]
}

/** Judge named operands, redirects and cwd by their real paths, never prose. */
export function analyzeCommandDataAccess(command, { shell, projectRoot, resolvedCwd, guard = resolveAddomDataGuard() } = {}) {
  if (!guard?.roots?.length) return { dataAccess: false, vaultAccess: false }
  const cwd = resolvedCwd || projectRoot
  const pathRefs = extractCommandPathRefs(command, { shell, maxRefs: Infinity, skipValueOnlyPaths: true })
  const unknown = new Set(pathRefs.unresolvedRefs)
  const refs = pathRefs.rawRefs.filter(token => !unknown.has(token))
  const writes = extractShellWriteTargets(command, { shell }).targets
  const vaults = guard.roots.flatMap(root => addomDataPathForms(path.join(root, 'vault.json')))
  const places = [...new Set(vaults)].map(value => ({ path: value, label: 'saved-keys vault' }))
  let dataAccess = !!cwd && isAddomDataPath(cwd, { guard, toolName: 'run_command' })
  let vaultAccess = false
  const traversedRefs = contentTraversalRefs(command, shell)
  for (const token of [...refs, ...writes]) {
    // Reassigned/unknown bindings cannot be resolved from the inherited env.
    // Their existing uncertainty policy asks; never guess the previous value.
    if (unknown.has(token)) continue
    const expanded = expandPathVariables(withoutStream(token), { cwd })
    if (expanded === null) continue
    // MSYS/Git Bash and WSL spell Windows volumes as /c and /mnt/c.
    const nativePath = process.platform === 'win32' ? expanded.replace(/^\/(?:mnt\/)?([a-z])(?=\/|$)/i, '$1:') : expanded
    const resolved = resolveTargetPath(nativePath, { cwd })
    if (!resolved) continue
    // A variable may expand to a stream path too. $env:NAME itself is never
    // stripped as a stream; the prefix remains variable syntax.
    const target = withoutStream(resolved.path)
    for (const form of addomDataPathForms(target)) {
      if (isAddomDataPath(form, { guard, toolName: 'run_command' })) dataAccess = true
      // A wildcard or directory operand that reaches the vault is no safer than
      // naming it. Following links first also covers project-local junctions.
      if (vaults.includes(form) || ((resolved.glob || traversedRefs.has(token))
        && findProtectedPlace(form, { places, glob: resolved.glob }))) vaultAccess = true
    }
  }
  return { dataAccess, vaultAccess }
}
