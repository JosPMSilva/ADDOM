// The branch menu's rows, built from main's branch list. Pure, so the order and the reasons a
// switch waits are testable without React.

const OPERATION_KEYS = { merge: 'merge', rebase: 'rebase', cherry_pick: 'cherryPick', revert: 'revert' }

/** What HEAD is called: the branch, or "Detached at <commit>" when no branch is checked out. */
export function describeGitHead({ branch = '', detached = false } = {}, t) {
  const name = String(branch || '')
  return detached && name ? t('core:sourceControl.branch.detachedAt', { defaultValue: 'Detached at {{commit}}', commit: name }) : name
}

function folderName(folderPath = '') {
  return String(folderPath || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || folderPath
}

/**
 * @param {{ list: null|{ branches: Array, worktrees: Array, busy?: boolean }, error?: string, current: string,
 *   operationKind: string, hasUnsavedTabs: boolean, t: Function }} input
 * @returns {{ items: Array<object|'separator'>, footerItems: Array<object> }} PointerMenu rows; the
 *   footer stays in view under a long list. Ids `branch:<name>`, `worktree:<path>`,
 *   `create`, `copy`; headings and a reason line are text only.
 */
export function buildBranchMenuItems({ list = null, error = '', current = '', operationKind = 'none', hasUnsavedTabs = false, t }) {
  const say = (key, defaultValue, values = {}) => t(`core:sourceControl.branch.${key}`, { defaultValue, ...values })
  const items = []
  // Why switching waits, when it does: one line above the list, the rows still shown.
  const operationKey = OPERATION_KEYS[operationKind]
  const reason = list?.busy
    ? say('waitTurn', 'An agent turn is running here. Switching waits until it ends.')
    : operationKey
    ? say(`waitOperation.${operationKey}`, {
      merge: 'Finish or abort the merge to switch branches.',
      rebase: 'Finish or abort the rebase to switch branches.',
      cherryPick: 'Finish or abort the cherry-pick to switch branches.',
      revert: 'Finish or abort the revert to switch branches.',
    }[operationKey])
    : hasUnsavedTabs
    ? say('waitUnsaved', 'Save the editor’s unsaved tabs to switch branches.')
    : ''
  const blocked = Boolean(reason)
  if (reason) items.push({ kind: 'heading', id: 'reason', label: reason, dataUi: 'source-control-branch-reason' })

  if (!list && error) {
    items.push({ kind: 'heading', id: 'error', label: error })
  } else if (!list) {
    items.push({ kind: 'heading', id: 'loading', label: say('loading', 'Reading branches…') })
  } else {
    // The current branch leads, so the tick is in view however long the list is.
    const here = list.branches.filter((branch) => !branch.worktreePath)
      .sort((left, right) => Number(right.name === current) - Number(left.name === current))
    const elsewhere = list.branches.filter((branch) => branch.worktreePath)
    for (const branch of here) {
      items.push({
        id: `branch:${branch.name}`,
        icon: 'git-branch',
        label: branch.name,
        checked: branch.name === current,
        disabled: blocked && branch.name !== current,
      })
    }
    if (elsewhere.length > 0) {
      items.push('separator', { kind: 'heading', id: 'worktrees', label: say('otherWorktrees', 'Open in another worktree') })
      for (const branch of elsewhere) {
        items.push({
          id: `worktree:${branch.worktreePath}`,
          icon: branch.worktreeMissing ? 'warning' : 'folder-open',
          label: branch.name,
          detail: branch.worktreeMissing ? say('missingFolder', 'Missing folder') : folderName(branch.worktreePath),
          disabled: branch.worktreeMissing,
        })
      }
    }
  }
  const footerItems = [{
    id: 'create',
    icon: 'plus',
    label: current
      ? say('create', 'Create branch from {{branch}}…', { branch: current })
      : say('createHere', 'Create branch from this commit…'),
    // A new branch starts at this commit, so unsaved tabs keep their text; only a turn or an operation waits.
    disabled: Boolean(list?.busy || operationKey),
  }]
  if (current) footerItems.push({ id: 'copy', icon: 'copy', label: say('copy', 'Copy branch name') })
  return { items, footerItems }
}
