import React from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import useEditorStore from '../store/useEditorStore.js'
import useSourceControlStore, { hasUnsavedTabsIn } from '../store/useSourceControlStore.js'
import useWorkspaceStore from '../store/useWorkspaceStore.js'
import { writeClipboardText } from '../utils/clipboard-write.mjs'
import Icon from './ui/Icon.jsx'
import PointerMenu from './ui/PointerMenu.jsx'
import { buildBranchMenuItems } from './source-control-branches.mjs'

const BRANCH_MENU_MAX_HEIGHT = 420

/**
 * The panel's branch line as a button: its menu lists this folder's branches (the current one
 * ticked), branches open in other worktrees (each opens that folder as a project), then Create
 * branch and Copy branch name. Creating swaps the line for a name field.
 */
export function BranchMenuButton({ projectFolder = '', branch = '', detached = false, title = '', folder = '', repoRoot = '', operation = null }) {
  const { t } = useRendererTranslation(['core'])
  const [menu, setMenu] = React.useState(null)
  const [creating, setCreating] = React.useState(false)
  const [draft, setDraft] = React.useState('')
  const loadBranches = useSourceControlStore((state) => state.loadBranches)
  const changeBranch = useSourceControlStore((state) => state.changeBranch)
  const branchList = useSourceControlStore((state) => state.branchList)
  const pending = useSourceControlStore((state) => String(state.indexActionPending || '').startsWith('branch:') || state.commitPending === true)
  const hasUnsavedTabs = useEditorStore((state) => hasUnsavedTabsIn(state.tabs, projectFolder, repoRoot))
  const label = t('core:sourceControl.branch.menu', { defaultValue: 'Branches' })

  const { items, footerItems } = buildBranchMenuItems({
    list: branchList && branchList.repoRoot ? branchList : null,
    error: String(branchList?.error || ''),
    current: detached ? '' : branch,
    operationKind: String(operation?.kind || 'none'),
    hasUnsavedTabs,
    t,
  })

  const open = (event) => {
    if (menu) {
      setMenu(null)
      return
    }
    const box = event.currentTarget.getBoundingClientRect()
    setMenu({ point: { x: box.left, y: box.bottom + 4 }, trigger: event.currentTarget })
    void loadBranches(projectFolder)
  }

  const choose = (id) => {
    setMenu(null)
    if (id === 'create') {
      setDraft('')
      setCreating(true)
    } else if (id === 'copy') {
      void writeClipboardText(branch)
    } else if (id.startsWith('branch:')) {
      void changeBranch(projectFolder, id.slice('branch:'.length))
    } else if (id.startsWith('worktree:')) {
      void useWorkspaceStore.getState().openProjectPath(id.slice('worktree:'.length))
    }
  }

  if (creating) {
    const submit = async () => {
      const name = draft.trim()
      if (!name) return
      const result = await changeBranch(projectFolder, name, { create: true })
      if (result?.ok) setCreating(false)
    }
    return (
      <form
        className="flex min-w-0 flex-1 items-center gap-2"
        data-ui="source-control-branch-create"
        onSubmit={(event) => { event.preventDefault(); void submit() }}
      >
        <Icon name="git-branch" size={15} className="shrink-0 text-text-tertiary" />
        <input
          autoFocus
          value={draft}
          disabled={pending}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            setCreating(false)
          }}
          onBlur={() => { if (!draft.trim()) setCreating(false) }}
          aria-label={t('core:sourceControl.branch.newName', { defaultValue: 'New branch name' })}
          placeholder={t('core:sourceControl.branch.newNamePlaceholder', { defaultValue: 'New branch from {{branch}}', branch: branch || 'HEAD' })}
          data-ui="source-control-branch-name"
          className="h-7 min-w-0 flex-1 rounded-md bg-surface-panel-alt px-2.5 text-[11px] text-text-primary outline-none placeholder:text-text-tertiary focus:ring-1 focus:ring-accent-muted"
        />
      </form>
    )
  }

  return (
    <>
      <button
        type="button"
        className="-ml-1.5 flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-xs transition-colors hover:bg-surface-panel"
        title={repoRoot || undefined}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
        aria-label={`${label}: ${title}`}
        disabled={pending}
        onClick={open}
        data-ui="source-control-branch"
      >
        <Icon name="git-branch" size={15} className="shrink-0 text-text-tertiary" />
        {/* The branch keeps its name; the folder gives way first. */}
        <span className="max-w-[70%] shrink-0 truncate font-medium text-text-primary">{title}</span>
        {folder ? <span className="min-w-0 truncate text-text-tertiary">{folder}</span> : null}
        <Icon name="caret-down" size={11} className="shrink-0 text-text-tertiary" />
      </button>
      {menu ? (
        <PointerMenu
          // Opens again once the branches arrive, so focus starts on a branch, not on Create.
          key={branchList && (branchList.repoRoot || branchList.error) ? 'ready' : 'loading'}
          menu={menu}
          items={items}
          footerItems={footerItems}
          label={label}
          dataUi="source-control-branch-menu"
          maxHeight={BRANCH_MENU_MAX_HEIGHT}
          onClose={(restoreFocus) => {
            if (restoreFocus) menu?.trigger?.focus?.()
            setMenu(null)
          }}
          onSelect={choose}
        />
      ) : null}
    </>
  )
}
