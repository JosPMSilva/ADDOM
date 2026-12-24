import fs from 'node:fs'

function readBase(basePath) {
  try { return JSON.parse(fs.readFileSync(basePath, 'utf8')) } catch { return null }
}

/**
 * Keeps the plan text the user last saw beside a written plan, so the plan view can show what changed. One
 * turn can write a plan several times: its first write keeps the text from before the turn, and the later
 * ones leave it. A plan first written in this turn has no earlier text.
 */
export function savePlanRevisionBase({ basePath = '', previousText = null, turnId = '' } = {}) {
  if (turnId && readBase(basePath)?.turnId === turnId) return
  try {
    fs.writeFileSync(basePath, JSON.stringify({ turnId, text: previousText }), { encoding: 'utf8', mode: 0o600 })
  } catch { /* the plan is saved; it only shows no changes */ }
}

/** The plan's text before its last revision, or '' when there was none. */
export function readPlanRevisionBase(basePath = '') {
  const text = readBase(basePath)?.text
  return typeof text === 'string' ? text : ''
}
