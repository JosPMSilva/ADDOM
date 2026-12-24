import { diffTokens, splitContentLines } from '../../../common/chat/diff-math.mjs'

// Equal lines kept after the last change, so an addition that ends like its neighbour stays whole.
const CONTEXT_LINES = 50

/** The runs of lines `next` changed in `opened`, as [start, end) in both. Null when the files are too long. */
function changedRuns(opened, next) {
  let head = 0
  while (head < opened.length && head < next.length && opened[head] === next[head]) head += 1
  let tail = 0
  const shortest = Math.min(opened.length, next.length) - head
  while (tail < shortest && opened[opened.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1
  tail = Math.max(0, tail - CONTEXT_LINES)
  const steps = diffTokens(opened.slice(head, opened.length - tail), next.slice(head, next.length - tail))
  return steps && steps.filter((step) => !step.same)
    .map((step) => ({ from: step.from.map((at) => at + head), to: step.to.map((at) => at + head) }))
}

const runsIn = (runs, start, end) => runs.filter((run) => run.to[0] < end && run.to[1] >= start)

/**
 * What each difference between the file on disk and the user's text is. `opened` is the text both started
 * from. `kind`: `disk` (changed on disk only), `mine` (changed by the user only) or `both`. `keep` is set when
 * both changed the same place: the lines from disk, and the user's line they go under.
 * Changes use Monaco's line numbers: an end of 0 means that side has no lines there.
 */
export function describeCompareBlocks(changes = [], { opened = '', disk = '', mine = '' } = {}) {
  const [openedLines, diskLines, mineLines] = [opened, disk, mine].map(splitContentLines)
  const diskRuns = changedRuns(openedLines, diskLines)
  const mineRuns = changedRuns(openedLines, mineLines)
  if (!diskRuns || !mineRuns) return []
  return (changes || []).map((change) => {
    const { originalStartLineNumber: diskStart, originalEndLineNumber: diskEnd } = change
    const { modifiedStartLineNumber: mineStart, modifiedEndLineNumber: mineEnd } = change
    const fromDisk = diskEnd ? runsIn(diskRuns, diskStart, diskEnd) : []
    const fromMine = mineEnd ? runsIn(mineRuns, mineStart, mineEnd) : []
    const mineChanged = mineEnd ? fromMine.length > 0 : !fromDisk.length
    const diskChanged = diskEnd ? fromDisk.length > 0 : !mineChanged
    const kind = mineChanged && diskChanged ? 'both' : mineChanged ? 'mine' : 'disk'
    let keep = null
    for (const own of fromMine) {
      const other = fromDisk.find((run) => run.from.join() === own.from.join())
      if (other && own.to[1] > own.to[0] && other.to[1] > other.to[0]) {
        keep ||= { after: own.to[1], lines: diskLines.slice(...other.to) }
      }
    }
    return { mineStart, kind, keep }
  })
}
