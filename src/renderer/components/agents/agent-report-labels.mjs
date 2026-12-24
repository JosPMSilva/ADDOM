/**
 * Section and field names of an agent's report (Findings, File, Evidence, ...) in the app's
 * language. `translate(key, options)` is i18next's t; the English fallback is kept when a
 * key is missing.
 */
export function createAgentReportLabel(translate) {
  if (typeof translate !== 'function') return undefined
  return (key, fallback, values = {}) => {
    const fullKey = `core:agentReport.${key}`
    const text = translate(fullKey, { defaultValue: fallback, ...values })
    return typeof text === 'string' && text && text !== fullKey ? text : fallback
  }
}
