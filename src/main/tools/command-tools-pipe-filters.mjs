// Pipe filters: the commands after a | that only reshape what is piped into them, and the script blocks such a
// filter may take without running a command.

// Filters that only reshape the output piped into them.
export const PIPE_FILTER_PATTERN = /^(select-object|select|select-string|sls|sort-object|sort|measure-object|measure|format-table|ft|format-list|fl|out-string|out-null|out-host|findstr|more)\b/

// A script block that only tests the piped object, or compares it with literal values ({ $_.PSIsContainer },
// { $_.Name -match '\.log$' -and $_.Length -gt 1MB }), runs no command; any other block ({ & calc },
// @{e={ Remove-Item x }}) may run anything.
const PREDICATE_VALUE = String.raw`(?:'(?:[^']|'')*'|"[^"$\x60]*"|-?\d+(?:\.\d+)?(?:kb|mb|gb|tb|pb)?|\$(?:true|false|null))`
const PREDICATE = String.raw`(?:-not\s+|!)?\$_(?:\.\w+)*(?:\s+-(?:c|i)?(?:eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|contains|notcontains|in|notin)\s+${PREDICATE_VALUE})?`
const PREDICATE_BLOCK = new RegExp(String.raw`^\{\s*${PREDICATE}(?:\s+-(?:and|or)\s+${PREDICATE})*\s*\}$`, 'i')
export function onlyPredicateBlocks(segment = '') {
  if (!/[{}]/.test(segment)) return true
  const blocks = segment.match(/\{[^{}]*\}/g) || []
  const rest = segment.replace(/\{[^{}]*\}/g, '')
  return !/[{}]/.test(rest) && blocks.every((block) => PREDICATE_BLOCK.test(block))
}

// sort writes a file with -o/--output, so a sort filter that names one is a write, not a reshape.
export const SORT_OUTPUT_FILE = /^sort\b[^|]*\s(?:-o\b|--output\b)/i
