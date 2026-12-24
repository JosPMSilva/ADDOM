export function normalizeComposerRoleTargets(value = []) {
  const targets = []
  for (const row of Array.isArray(value) ? value.slice(0, 100) : []) {
    const id = typeof row?.id === 'string' ? row.id.trim() : ''
    const name = typeof row?.name === 'string' ? row.name.trim() : ''
    if (id && name && !targets.some((target) => target.id === id)) targets.push({ id, name })
  }
  return targets
}

/** A saved draft: the typed text, its chips (composer blocks), and the agent roles it names. */
export function restoreComposerDraft(value = '') {
  return typeof value === 'string'
    ? { text: value, blocks: [], roleTargets: [] }
    : {
        text: typeof value?.text === 'string' ? value.text : '',
        blocks: Array.isArray(value?.blocks) ? value.blocks : [],
        roleTargets: normalizeComposerRoleTargets(value?.roleTargets),
      }
}

export function composerRoleTargetsFromDelegation(value) {
  return normalizeComposerRoleTargets((Array.isArray(value?.tasks) ? value.tasks : []).map((task) => ({ id: task?.agentRoleId, name: task?.agentRole })))
}

export function buildComposerRoleDelegation(text, targets, availableRoles = [], t = (_key, options) => options.defaultValue) {
  const selected = normalizeComposerRoleTargets(targets)
  if (!selected.length) return null
  const roles = selected.map((target) => availableRoles.find((role) => role.id === target.id))
  if (roles.some((role) => !role)) return { ok: false, error: 'role_not_found', message: t('core:composerReferences.selectedRoleMissing', { defaultValue: 'A selected agent role is no longer available. Remove it or select another role.' }) }
  const instruction = String(text ?? '').trim()
  if (!instruction) return { ok: false, error: 'missing_instruction', message: t('core:composerReferences.selectedRoleInstructionMissing', { defaultValue: 'Write an instruction for the selected agents.' }) }
  return {
    ok: true, route: roles.length === 1 ? 'orchestrated_single' : 'orchestrated_fanout',
    roles, instruction,
    tasks: roles.map((role, index) => ({ task_id: `task_${index + 1}`, agentRoleId: role.id, agentRole: role.name, instruction })),
  }
}
