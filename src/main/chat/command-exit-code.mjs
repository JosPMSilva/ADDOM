// A sandbox fallback puts these lines before the command's own result.
const FALLBACK_HEADER = /^(?:Execution target: [^\n]*|sandbox_[a-z_]+: [^\n]*)\n/
const EXIT_LINE = /^(?:Tool error: )?(?:(?:Install sandbox |Background )?command (?:exited with code|failed with exit code)|Background command completed quickly \([^\n]*\), exit code|PowerShell reported shell errors \(process exit code) (-?\d+)/i

/** The nonzero exit a command result names in its opening line, or null. The command's own output is
 * never read for it, so a passing run that prints "exited with code 1" is not taken for a failed one. */
export function namedCommandExitCode(result) {
  let head = String(result ?? '')
  while (FALLBACK_HEADER.test(head)) head = head.replace(FALLBACK_HEADER, '')
  const match = EXIT_LINE.exec(head)
  return match ? Number(match[1]) : null
}
