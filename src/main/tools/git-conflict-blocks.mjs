// Conflict regions in a working file, as Git writes them (git-merge, "How conflicts are presented"):
//   <<<<<<< ours-label
//   ours lines
//   ||||||| base-label      (only with merge.conflictStyle diff3 or zdiff3)
//   base lines
//   =======
//   theirs lines
//   >>>>>>> theirs-label
// Marker length is 7 unless the `conflict-marker-size` attribute changes it. Pure: no Git, no disk.

function markerRe(char, size, withLabel) {
  const run = `${char === '|' ? '\\|' : char}{${size}}`
  return withLabel ? new RegExp(`^${run}(?:$|[ \\t](.*)$)`) : new RegExp(`^${run}$`)
}

/**
 * @returns {{ bom: boolean, raw: string[], lines: string[],
 *   blocks: Array<{ index: number, start: number, baseAt: number, middle: number, end: number, ours: string[],
 *   base: string[]|null, theirs: string[], oursLabel: string, baseLabel: string, theirsLabel: string }> }}
 * `raw` holds each line with its own ending, `lines` the same lines without it.
 * `start`, `baseAt` (-1 without a base section), `middle` and `end` are 0-based line indexes of the
 * markers.
 * A region with no closing marker is not a block: Git always closes what it opens.
 */
export function parseConflictBlocks(text = '', { markerSize = 7 } = {}) {
  let source = String(text || '')
  const bom = source.charCodeAt(0) === 0xfeff
  if (bom) source = source.slice(1)
  const raw = source.match(/[^\n]*\n|[^\n]+$/g) || []
  const lines = raw.map((line) => line.replace(/\r?\n$/, ''))
  const open = markerRe('<', markerSize, true)
  const base = markerRe('|', markerSize, true)
  const middle = markerRe('=', markerSize, false)
  const close = markerRe('>', markerSize, true)

  const blocks = []
  let index = 0
  while (index < lines.length) {
    const opening = open.exec(lines[index])
    if (!opening) { index += 1; continue }
    const block = { start: index, baseAt: -1, middle: -1, ours: [], base: null, theirs: [], oursLabel: (opening[1] || '').trim(), baseLabel: '', theirsLabel: '' }
    let part = 'ours'
    let cursor = index + 1
    let closed = false
    for (; cursor < lines.length; cursor += 1) {
      const line = lines[cursor]
      let match
      if (part === 'ours' && (match = base.exec(line))) {
        part = 'base'
        block.base = []
        block.baseAt = cursor
        block.baseLabel = (match[1] || '').trim()
      } else if ((part === 'ours' || part === 'base') && middle.test(line)) {
        part = 'theirs'
        block.middle = cursor
      } else if (part === 'theirs' && (match = close.exec(line))) {
        block.theirsLabel = (match[1] || '').trim()
        closed = true
        break
      } else if (part === 'ours' && open.test(line)) {
        break // A second opening before this one closed: not a Git conflict region.
      } else {
        block[part].push(line)
      }
    }
    if (!closed) { index += 1; continue }
    blocks.push({ index: blocks.length, ...block, end: cursor })
    index = cursor + 1
  }
  return { bom, raw, lines, blocks }
}

/**
 * The file text with one block replaced by the chosen side. `both` keeps ours, then theirs;
 * `both_theirs_first` the other way round (in a rebase, theirs is yours).
 * Every line keeps its own ending, so a file with mixed endings changes only in this region.
 */
export function resolveConflictBlock(text, blockIndex, choice, options = {}) {
  const parsed = parseConflictBlocks(text, options)
  const block = parsed.blocks[blockIndex]
  if (!block) return { ok: false, error: 'conflict_not_found' }
  const { raw } = parsed
  const ours = raw.slice(block.start + 1, block.baseAt >= 0 ? block.baseAt : block.middle)
  const theirs = raw.slice(block.middle + 1, block.end)
  const kept = { ours, theirs, both: [...ours, ...theirs], both_theirs_first: [...theirs, ...ours] }[choice]
  if (!kept) return { ok: false, error: 'invalid_choice' }
  let next = [...raw.slice(0, block.start), ...kept, ...raw.slice(block.end + 1)].join('')
  if (block.end === raw.length - 1 && !raw[block.end].endsWith('\n')) next = next.replace(/\r?\n$/, '')
  return { ok: true, text: `${parsed.bom ? '\uFEFF' : ''}${next}`, remaining: parsed.blocks.length - 1 }
}
