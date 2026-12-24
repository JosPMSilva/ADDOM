// Notice meta, version 2. The checkpoint row keeps the full lists; the notice
// keeps a reference and counts, so its size stays flat as history grows.
export const CHECKPOINT_NOTICE_VERSION = 2
const FIRST_GAPS = 20

// Id arrays become counts; scalar fields (budget, tokens, version) stay.
export function checkpointNoticeUserRetention(retention) {
  if (!retention) return null
  const out = {}, counts = {}
  for (const [key, value] of Object.entries(retention)) {
    if (Array.isArray(value)) counts[key] = value.length
    else out[key] = value
  }
  return { ...out, counts }
}

// Gap totals across a chain: each checkpoint adds its own gaps to its
// parent's totals. Codes keep first-appearance order; `first` keeps 20.
export function mergeCheckpointGapTotals(totals = null, gaps = []) {
  const codes = { ...(totals?.codes || {}) }
  for (const gap of gaps) {
    const code = String(gap?.code || gap?.reason || 'unknown')
    codes[code] = (codes[code] || 0) + 1
  }
  return { count: (totals?.count || 0) + gaps.length, codes, first: [...(totals?.first || []), ...gaps].slice(0, FIRST_GAPS) }
}

export const checkpointNoticeGaps = (gaps = []) => mergeCheckpointGapTotals(null, gaps)
