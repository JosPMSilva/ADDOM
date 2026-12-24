import React from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { ICON_BUTTON } from './chat/ChangesRowParts.jsx'
import { ABORT_KEYS, describeGitOperation } from './source-control-conflicts.mjs'
import ActionButton from './ui/ActionButton.jsx'
import Icon from './ui/Icon.jsx'
import PointerMenu from './ui/PointerMenu.jsx'

/**
 * The operation in progress, above the list: what comes in, and what is left before committing.
 * A stash pop leaves no state, so conflicts without an operation read as applying stashed changes.
 */
export function MergeLine({
  operation = null, conflictCount = 0, stashResolved = false, pending = false, busy = false, onAbort, onDropStash, onKeepStash,
}) {
  const { t } = useRendererTranslation(['core'])
  const [menu, setMenu] = React.useState(null)
  const described = describeGitOperation(operation, conflictCount)
  if (!described && stashResolved) return <StashKeptLine pending={pending} busy={busy} onDropStash={onDropStash} onKeepStash={onKeepStash} />
  if (!described) return null
  // Between two commits Git can no longer rewind (a commit was made by hand), so there is no abort.
  const abortKey = operation?.paused ? '' : ABORT_KEYS[String(operation?.kind || '')] || ''
  const abortLabel = abortKey ? t(`core:sourceControl.operation.abort.${abortKey}`, {
    defaultValue: { merge: 'Abort merge', rebase: 'Abort rebase', cherryPick: 'Abort cherry-pick', revert: 'Abort revert' }[abortKey],
  }) : ''
  const menuLabel = t('core:sourceControl.operation.more', { defaultValue: 'More actions' })
  const SLOT = '\u0001'
  const slots = Object.fromEntries(Object.keys(described.values).map((name) => [name, `${SLOT}${name}${SLOT}`]))
  const sentence = t(`core:sourceControl.operation.${described.key}`, {
    defaultValue: {
      merge: 'Merging {{incoming}} into {{current}}.',
      rebase: 'Rebasing {{current}} onto {{incoming}}.',
      cherryPickFrom: 'Applying commit {{commit}} from {{incoming}}.',
      cherryPick: 'Applying commit {{commit}}.',
      revert: 'Reverting commit {{commit}}.',
      stash: 'Applying stashed changes.',
      conflicts: 'Git stopped on conflicts.',
      pausedCherryPick: '{count, plural, one {Cherry-pick paused with # commit left to apply.} other {Cherry-pick paused with # commits left to apply.}}',
      pausedRevert: '{count, plural, one {Revert paused with # commit left to undo.} other {Revert paused with # commits left to undo.}}',
    }[described.key],
    ...(described.count === undefined ? {} : { count: described.count }),
    ...slots,
  })
  // Names go in as slots so each language keeps its word order, then show in the text's strong weight.
  const parts = String(sentence).split(SLOT).map((part, index) => (index % 2 === 1 && part in described.values
    ? <b key={index} className="font-medium text-text-primary">{described.values[part]}</b>
    : part))
  // A rebase goes on with Git's next step, not a commit.
  const left = conflictCount > 0 && operation?.kind === 'rebase'
    ? t('core:sourceControl.operation.leftContinue', { defaultValue: '{count, plural, one {# file left to resolve before the rebase can continue.} other {# files left to resolve before the rebase can continue.}}', count: conflictCount })
    : conflictCount > 0
    ? t('core:sourceControl.operation.left', { defaultValue: '{count, plural, one {# file left to resolve before you can commit.} other {# files left to resolve before you can commit.}}', count: conflictCount })
    : t('core:sourceControl.operation.resolved', { defaultValue: 'All conflicts are resolved.' })
  return (
    <div className="mx-2 mb-1 mt-1 flex items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-[12px] text-text-secondary" data-ui="source-control-operation" data-operation={String(operation?.kind || 'none')}>
      <Icon name="git-branch" size={14} className="mt-px shrink-0 text-warning" aria-hidden="true" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{parts}{described.count === undefined ? <> {left}</> : null}<BusyNote busy={busy} /></span>
      {abortKey ? (
        <button
          type="button"
          className={`${ICON_BUTTON} -my-1 -mr-1.5`}
          title={menuLabel}
          aria-label={menuLabel}
          aria-haspopup="menu"
          aria-expanded={Boolean(menu)}
          disabled={pending || busy}
          data-ui="source-control-operation-more"
          onClick={(event) => {
            if (menu) {
              setMenu(null)
              return
            }
            const box = event.currentTarget.getBoundingClientRect()
            setMenu({ point: { x: box.right, y: box.bottom + 4 }, alignEnd: true, trigger: event.currentTarget })
          }}
        >
          <Icon name="dots-three" size={14} />
        </button>
      ) : null}
      {menu ? (
        <PointerMenu
          menu={menu}
          items={[{ id: 'abort', label: abortLabel }]}
          label={menuLabel}
          dataUi="source-control-operation-menu"
          onClose={(restoreFocus) => {
            if (restoreFocus) menu?.trigger?.focus?.()
            setMenu(null)
          }}
          onSelect={() => {
            setMenu(null)
            onAbort?.(abortKey)
          }}
        />
      ) : null}
    </div>
  )
}

/** Why the operation's controls are off while an agent works. */
function BusyNote({ busy = false }) {
  const { t } = useRendererTranslation(['core'])
  return busy ? (
    <span className="mt-0.5 block text-text-tertiary" data-ui="source-control-busy">
      {t('core:sourceControl.operation.waitTurn', { defaultValue: 'An agent is working here. Keeping a side, continuing and aborting wait until it ends.' })}
    </span>
  ) : null
}

/** After a conflicted stash pop is resolved: Git kept the stash, and dropping it is the user's call. */
function StashKeptLine({ pending = false, busy = false, onDropStash, onKeepStash }) {
  const { t } = useRendererTranslation(['core'])
  return (
    <div className="mx-2 mb-1 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md bg-surface-panel-alt px-3 py-2 text-[12px] text-text-secondary" data-ui="source-control-operation" data-operation="stash_kept">
      <Icon name="git-branch" size={14} className="shrink-0 text-text-tertiary" aria-hidden="true" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {t('core:sourceControl.operation.stashKept', { defaultValue: 'The stashed changes are applied. Git kept the stash in case you need it again.' })}
        <BusyNote busy={busy} />
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        <ActionButton size="xs" variant="quiet" disabled={pending} onClick={() => onKeepStash?.()} data-ui="source-control-stash-keep">
          {t('core:sourceControl.operation.keepStash', { defaultValue: 'Keep it' })}
        </ActionButton>
        <ActionButton size="xs" variant="secondary" disabled={pending || busy} onClick={() => onDropStash?.()} data-ui="source-control-stash-drop">
          {t('core:sourceControl.operation.dropStash', { defaultValue: 'Drop the stash' })}
        </ActionButton>
      </span>
    </div>
  )
}
