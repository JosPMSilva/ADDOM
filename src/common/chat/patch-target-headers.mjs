const PATCH_HEADER_PREFIXES = [
  ['*** Add File: ', 'create'],
  ['*** Update File: ', 'update'],
  ['*** Delete File: ', 'delete'],
]

export function parsePatchOperationHeader(value = '') {
  const line = String(value || '').trimStart()
  for (const [prefix, operation] of PATCH_HEADER_PREFIXES) {
    if (!line.startsWith(prefix)) continue
    const path = line.slice(prefix.length)
    return path.trim() ? { operation, path } : null
  }
  return null
}

export function extractPatchTargetOperations(patchText = '') {
  const operations = []
  let expectingMoveLine = false
  for (const line of String(patchText || '').replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = String(line || '').trimStart()
    if (trimmed === '*** End Patch') break
    if (expectingMoveLine && trimmed.startsWith('*** Move to: ')) {
      expectingMoveLine = false
      const destination = trimmed.slice('*** Move to: '.length).trim()
      const source = operations.at(-1)
      if (destination && source?.operation === 'update') {
        operations[operations.length - 1] = { operation: 'move', from: source.path, to: destination }
      }
      continue
    }
    expectingMoveLine = false
    const header = parsePatchOperationHeader(line)
    if (header) {
      operations.push({ ...header, path: header.path.trim() })
      expectingMoveLine = header.operation === 'update'
    }
  }
  return operations
}
