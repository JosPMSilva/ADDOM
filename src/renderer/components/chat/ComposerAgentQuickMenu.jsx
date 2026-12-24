import React from 'react'
import Icon from '../ui/Icon.jsx'
import { useDialogFocusTrap } from '../use-dialog-focus-trap.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore from '../../store/useAppStore.js'
import useSettingsStore from '../../store/useSettingsStore.js'
import useMenuInlineFit from './use-menu-inline-fit.js'
import { formatEffortLabel } from './chat-composer-control-rail-labels.mjs'

function normalizeAgentRoles(roles = []) {
  if (!Array.isArray(roles)) return []
  return roles
    .filter((role) => role && typeof role === 'object')
    .map((role) => ({
      id: String(role.id || '').trim(),
      name: String(role.name || '').trim(),
      providerId: String(role.providerId || '').trim(),
      model: String(role.model || '').trim(),
      canWriteFiles: !!role.canWriteFiles,
      available: role.available !== false,
      providerName: String(role.providerName || role.providerId || ''),
      modelLabel: String(role.modelLabel || role.model || ''),
      reasoningEffort: String(role.reasoningEffort || '').trim(),
    }))
    .filter((role) => role.id && role.name)
}

// Picking a role sends the run to its provider, so the route is shown before the choice.
// A role's own effort shows only when one is set; otherwise the assistant picks it per task.
function RoleRoute({ role, t }) {
  const effort = role.reasoningEffort ? formatEffortLabel(role.reasoningEffort, t) : ''
  const route = [role.providerName, role.modelLabel, effort].filter(Boolean).join(' · ')
  if (!route) return null
  return <span className="block truncate text-[10px] text-text-muted" data-ui="agent-quick-menu-route">{route}</span>
}

export default function ComposerAgentQuickMenu({
  open,
  onClose,
  roles,
  loading,
  onRefresh,
  onInsert,
}) {
  const { t } = useRendererTranslation(['core'])
  // With Agent delegation off a picked role cannot start, so the menu says so instead of offering roles.
  const delegationOff = useSettingsStore((state) => state.coreSettings?.agentSettings?.enabled === false)
  const [route, setRoute] = React.useState('orchestrated_single')
  const [selectedRoleIds, setSelectedRoleIds] = React.useState([])
  const dialogRef = React.useRef(null)
  const menuInlineFit = useMenuInlineFit(open, dialogRef)
  const [maxHeight, setMaxHeight] = React.useState(0)
  useDialogFocusTrap(open, dialogRef)

  // A press outside closes it, like the other composer menus; its own toggle button is left to toggle.
  React.useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event) => {
      if (dialogRef.current?.contains(event.target)) return
      if (event.target?.closest?.('[data-ui="chat-composer-agents-menu-toggle"]')) return
      onClose?.()
    }
    window.addEventListener('mousedown', onPointerDown, true)
    return () => window.removeEventListener('mousedown', onPointerDown, true)
  }, [open, onClose])

  // The menu opens upward from the composer; with the terminal open there may be little room,
  // so it is capped to the space above the composer; the header stays visible and the role list scrolls.
  React.useLayoutEffect(() => {
    if (!open) return undefined
    const measure = () => {
      const anchor = dialogRef.current?.offsetParent
      if (!anchor) return
      const boundary = dialogRef.current.closest('[data-ui="chat-panel-content-layer"]')
      const top = boundary ? boundary.getBoundingClientRect().top : 0
      setMaxHeight(Math.max(64, Math.floor(anchor.getBoundingClientRect().top - top - 16)))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [open])

  React.useEffect(() => {
    if (!open) {
      setRoute('orchestrated_single')
      setSelectedRoleIds([])
    }
  }, [open])

  const normalizedRoles = React.useMemo(() => normalizeAgentRoles(roles), [roles])
  const firstAvailableRoleId = normalizedRoles.slice(0, 20).find((role) => role.available)?.id || ''
  const selectedRoles = normalizedRoles.filter((role) => role.available && selectedRoleIds.includes(role.id))

  const toggleRole = React.useCallback((role) => {
    if (!role?.id) return
    setSelectedRoleIds((prev) => (
      prev.includes(role.id)
        ? prev.filter((id) => id !== role.id)
        : [...prev, role.id]
    ))
  }, [])

  const handleSingleClick = React.useCallback((role) => {
    if (!role) return
    onInsert?.({ route: 'orchestrated_single', roles: [role] })
    onClose?.()
  }, [onInsert, onClose])

  const handleInsertFanout = React.useCallback(() => {
    if (selectedRoles.length === 0) return
    onInsert?.({
      route: selectedRoles.length <= 1 ? 'orchestrated_single' : 'orchestrated_fanout',
      roles: selectedRoles,
    })
    onClose?.()
  }, [onInsert, onClose, selectedRoles])

  if (!open) return null

  return (
    <div
      // Its toggle is at the right of the line under the composer, so it opens above that side.
      className="absolute right-0 bottom-full z-50 mb-2 flex w-max min-w-[min(15rem,var(--menu-inline-available,100vw))] max-w-[min(35rem,88vw,var(--menu-inline-available,100vw))] flex-col gap-1 overflow-hidden rounded-lg border border-surface-border bg-surface-raised p-1 shadow-[0_18px_40px_rgb(var(--theme-shadow-rgb)_/_0.24)]"
      data-ui="direct-agent-menu"
      style={{ ...menuInlineFit, ...(maxHeight > 0 ? { maxHeight: `${maxHeight}px` } : {}) }}
      ref={dialogRef}
      role="dialog"
      aria-label={t('core:chat.controlRail.directAgentsMenu')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose?.() }
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-1">
        <div className="text-[11px] font-medium text-text-primary">{t('core:agentQuickMenu.title')}</div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onRefresh?.()}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-panel-alt hover:text-text-primary active:text-accent-soft"
            title={t('core:agentQuickMenu.refresh')}
            aria-label={t('core:agentQuickMenu.refresh')}
          >
            <Icon name="arrow-clockwise" className="text-[13px]" />
          </button>
          <button
            type="button"
            onClick={() => onClose?.()}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-panel-alt hover:text-text-primary active:text-accent-soft"
            title={t('core:uiLabels.close')}
            aria-label={t('core:uiLabels.close')}
          >
            <Icon name="x" className="text-[13px]" />
          </button>
        </div>
      </div>

      {/* The two ways to mention roles, each with its line of what it does; with no roles there is nothing to choose. */}
      <div className={`flex shrink-0 items-center gap-1 px-1${delegationOff || (!loading && normalizedRoles.length === 0) ? ' hidden' : ''}`}>
        <button
          type="button"
          onClick={() => setRoute('orchestrated_single')}
          aria-pressed={route === 'orchestrated_single'}
          className={`rounded-md px-2 py-1 text-[10px] transition-colors ${route === 'orchestrated_single' ? 'bg-surface-panel-alt text-accent-soft' : 'text-text-secondary hover:bg-surface-panel-alt hover:text-text-primary'}`}
        >
          {t('core:agentQuickMenu.single')}
        </button>
        <button
          type="button"
          onClick={() => setRoute('orchestrated_fanout')}
          aria-pressed={route === 'orchestrated_fanout'}
          className={`rounded-md px-2 py-1 text-[10px] transition-colors ${route === 'orchestrated_fanout' ? 'bg-surface-panel-alt text-accent-soft' : 'text-text-secondary hover:bg-surface-panel-alt hover:text-text-primary'}`}
        >
          {t('core:agentQuickMenu.fanout')}
        </button>
      </div>
      {!delegationOff && !loading && normalizedRoles.length > 0 ? (
        <p data-ui="agent-quick-menu-route-hint" className="px-2 text-[10px] leading-4 text-text-muted">
          {route === 'orchestrated_fanout' ? t('core:agentQuickMenu.fanoutHint') : t('core:agentQuickMenu.singleHint')}
        </p>
      ) : null}

      {delegationOff ? (
        <div className="px-2 py-2 text-[11px] text-text-secondary" data-ui="agent-quick-menu-delegation-off">
          <p>{t('core:agentQuickMenu.delegationOff')}</p>
          <button type="button" data-ui="agent-quick-menu-open-settings" className="mt-2 rounded-md border border-surface-border px-2 py-1 text-accent"
            onClick={() => { onClose?.(); useAppStore.getState().openSettingsTarget({ categoryId: 'agents' }) }}>
            {t('core:agentQuickMenu.openAgentSettings')}
          </button>
        </div>
      ) : loading ? (
        <div className="px-1 py-1 text-[11px] text-text-muted">{t('core:agentQuickMenu.loading')}</div>
      ) : normalizedRoles.length === 0 ? (
        <div className="px-2 py-2 text-[11px] text-text-secondary">
          <p>{t('core:agentQuickMenu.noRoles', { defaultValue: 'No agent roles yet. The assistant can still start helpers on its own; a role sets their model, tools and instructions.' })}</p>
          <button type="button" data-ui="agent-setup-action" autoFocus className="mt-2 rounded-md border border-surface-border px-2 py-1 text-accent"
            onClick={() => { onClose?.(); useAppStore.getState().openSettingsTarget({categoryId:'agents',sectionId:'agent-roles'}) }}>
            {t('core:agentQuickMenu.setUpRoles', { defaultValue: 'Set up roles' })}
          </button>
        </div>
      ) : (
        <div className="grid max-h-64 min-h-0 shrink grid-cols-1 gap-0.5 overflow-y-auto p-1 scrollbar-thin">
          {/* The list scrolls, so it keeps room on every side for a row's focus ring. */}
          {normalizedRoles.slice(0, 20).map((role) => {
            // The menu opens on its first usable role, not on the header's refresh button.
            const firstChoice = role.id === firstAvailableRoleId
            const selected = selectedRoleIds.includes(role.id)
            if (route === 'orchestrated_single') {
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => handleSingleClick(role)}
                  disabled={!role.available}
                  autoFocus={firstChoice}
                  className="group rounded-md px-2 py-1.5 text-left text-text-secondary transition-colors hover:bg-surface-panel-alt hover:text-text-primary"
                >
                  <div className="flex min-h-6 items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-xs font-medium">{role.name}</span>
                    {!role.available && <span className="text-xs text-warning-soft">{t('core:providerAvailability', { defaultValue: 'Unavailable' })}</span>}
                    {role.canWriteFiles ? <span className="shrink-0 text-[10px] text-text-tertiary">{t('core:agentQuickMenu.write')}</span> : null}
                  </div>
                  <RoleRoute role={role} t={t} />
                </button>
              )
            }
            return (
              <button
                key={role.id}
                type="button"
                onClick={() => toggleRole(role)}
                aria-pressed={selected}
                disabled={!role.available}
                autoFocus={firstChoice}
                className={`rounded-md px-2 py-1.5 text-left transition-colors ${selected
                  ? 'bg-surface-panel-alt text-text-primary'
                  : 'text-text-secondary hover:bg-surface-panel-alt hover:text-text-primary'
                  }`}
              >
                <div className="flex min-h-6 items-center justify-between gap-2">
                  <div className="min-w-0 truncate text-xs font-medium">{role.name}</div>
                  {!role.available && <span className="text-xs text-warning-soft">{t('core:providerAvailability', { defaultValue: 'Unavailable' })}</span>}
                  {selected ? <span className="shrink-0 text-[10px] text-accent-soft">{t('core:agentQuickMenu.selected')}</span> : null}
                  {!selected && role.canWriteFiles ? <span className="shrink-0 text-[10px] text-text-tertiary">{t('core:agentQuickMenu.write')}</span> : null}
                </div>
                <RoleRoute role={role} t={t} />
              </button>
            )
          })}
          {normalizedRoles.length > 20 && (
            <div className="px-1 text-[10px] text-text-tertiary">{t('core:agentQuickMenu.showingFirst', { count: 20 })}</div>
          )}
        </div>
      )}

      {route === 'orchestrated_fanout' && (
        <div className="flex shrink-0 items-center justify-between gap-2 px-1 pt-1">
          <div className="text-[10px] text-text-muted">
            {t(`core:agentQuickMenu.${selectedRoles.length === 1 ? 'selectedOne' : 'selectedOther'}`, { count: selectedRoles.length })}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedRoleIds([])}
              disabled={selectedRoles.length === 0}
              className="rounded-md border border-surface-border bg-surface px-2 py-1 text-[10px] text-text-secondary hover:border-border-hover disabled:opacity-40"
            >
              {t('core:agentQuickMenu.clear')}
            </button>
            <button
              type="button"
              onClick={handleInsertFanout}
              disabled={selectedRoles.length === 0}
              className="rounded-md bg-primary-fill px-2 py-1 text-[10px] text-on-primary hover:bg-primary-fill-hover disabled:opacity-40"
            >
              {t('core:agentQuickMenu.insert')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
