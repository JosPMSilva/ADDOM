// Where in a file a reference points. Answers cite one line ("a.ts:12"), a place in it ("a.ts:12:5"),
// a range ("a.ts:12-20", "a.ts#L12-L20") or several ("a.ts:12, 30-34"); the file opens at the first.
const HASH_LOCATION = /^(.*?)#L(\d+)(?:C(\d+))?(?:-L?\d+(?:C\d+)?)?$/i
const COLON_LOCATION = /^(.+?):(\d+)(?::(\d+))?(?:[-–]\d+(?::\d+)?)?(?:,\s*\d+(?:[-–]\d+)?)*$/

export function splitFileLocation(value = '') {
  const source = String(value || '').trim()
  const match = source.match(HASH_LOCATION) || source.match(COLON_LOCATION)
  const path = String(match?.[1] || '').trim()
  if (!path || Number(match[2]) < 1) return { path: source, line: undefined, column: undefined }
  return { path, line: Number(match[2]), column: Math.max(1, Number(match[3]) || 1) }
}
