// The turn option a /pipeline, /review or /council send carries (see required-command.mjs).
const clean = (value) => String(value ?? '').trim()

export function normalizeRequiredCommand(value = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const kind = clean(source.kind).toLowerCase()
  if (kind === 'pipeline') {
    const pipelineId = clean(source.pipelineId).slice(0, 120)
    return pipelineId ? { kind, pipelineId, context: clean(source.context).slice(0, 4_000) } : null
  }
  if (kind === 'council') {
    const instruction = clean(source.instruction).slice(0, 12_000)
    return instruction ? { kind, instruction } : null
  }
  return null
}
