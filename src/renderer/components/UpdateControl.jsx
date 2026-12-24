import React from 'react'
import { createPortal } from 'react-dom'
import useUpdateStore from '../store/useUpdateStore.js'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { VISIBLE_UPDATE_PHASES, getUpdateStatus, getUpdateVersion } from './update-presentation.mjs'
import { UpdateButton, UpdateInstallConfirmation } from './UpdateSurface.jsx'

const TOOLTIP_HIDE_DELAY_MS = 200
const TOOLTIP_GAP_PX = 6

// An update waiting, in the title bar: its tooltip opens below it, right-aligned with it.
export default function UpdateControl({ activePanel }) {
  const { t } = useRendererTranslation(['settings'])
  const snapshot = useUpdateStore((state) => state.snapshot)
  const [hovered, setHovered] = React.useState(false)
  const [anchor, setAnchor] = React.useState(null)
  const [confirming, setConfirming] = React.useState(false)
  const [actionBusy, setActionBusy] = React.useState(false)
  const busyRef = React.useRef(false)
  const buttonRef = React.useRef(null)
  const hideTimerRef = React.useRef(0)
  const tooltipId = React.useId()
  const visible = Boolean(getUpdateVersion(snapshot) && VISIBLE_UPDATE_PHASES.has(snapshot.phase))
  const blocked = Boolean(snapshot.installBlockers?.length)
  const status = getUpdateStatus(t, snapshot)
  const blockers = snapshot.installBlockers?.map((blocker) => blocker.label).join('. ')
  const action = ['available', 'error'].includes(snapshot.phase)
    ? t('settings:blocks.updates.actions.download', { version: getUpdateVersion(snapshot) })
    : snapshot.phase === 'ready' && !blocked
      ? t('settings:blocks.updates.actions.restartAndInstall') : ''
  const label = snapshot.phase === 'error'
    ? t('settings:blocks.updates.sidebar.retry')
    : snapshot.phase === 'ready'
      ? blocked ? `${t('settings:blocks.updates.sidebar.waiting')} · ${blockers}` : `${action} · v${getUpdateVersion(snapshot)}`
      : snapshot.phase === 'available' ? action : status

  React.useEffect(() => { setHovered(false); setConfirming(false) }, [activePanel])
  React.useEffect(() => () => clearTimeout(hideTimerRef.current), [])
  React.useEffect(() => {
    if (!visible || snapshot.phase !== 'ready' || blocked) setConfirming(false)
  }, [visible, snapshot.phase, blocked])
  React.useEffect(() => {
    if (snapshot.phase !== 'ready' || !blocked) return undefined
    const refresh = () => { void useUpdateStore.getState().refreshInstallReadiness() }
    refresh()
    const interval = setInterval(refresh, 2_000)
    return () => clearInterval(interval)
  }, [snapshot.phase, blocked])
  React.useEffect(() => {
    if (!hovered) return undefined
    const dismiss = (event) => { if (event.key === 'Escape') setHovered(false) }
    document.addEventListener('keydown', dismiss)
    return () => document.removeEventListener('keydown', dismiss)
  }, [hovered])
  React.useLayoutEffect(() => {
    if (!hovered || !visible) return undefined
    const measure = () => {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (rect) setAnchor({ top: rect.bottom + TOOLTIP_GAP_PX, right: Math.max(8, window.innerWidth - rect.right) })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [hovered, visible])

  const invoke = async (install = false) => {
    if (busyRef.current) return
    const state = useUpdateStore.getState()
    if (install && (state.snapshot.phase !== 'ready' || state.snapshot.installBlockers.length)) return
    busyRef.current = true
    setActionBusy(true)
    setHovered(false)
    setConfirming(false)
    try {
      if (install) await state.installUpdate()
      else await state.downloadUpdate()
    } finally {
      busyRef.current = false
      setActionBusy(false)
    }
  }
  const activate = () => {
    if (actionBusy) return
    if (['available', 'error'].includes(snapshot.phase)) void invoke()
    else if (snapshot.phase === 'ready' && !blocked) {
      setHovered(false)
      setConfirming(true)
    }
  }
  if (!visible) return null
  const cancelHide = () => clearTimeout(hideTimerRef.current)
  const showTooltip = () => {
    cancelHide()
    setHovered(true)
  }
  // The pointer can cross the gap onto the tooltip and rest there (WCAG 1.4.13 Hoverable): leaving
  // the button or the tooltip closes it only after a short pause that entering either cancels.
  const hideSoon = () => {
    cancelHide()
    hideTimerRef.current = setTimeout(() => setHovered(false), TOOLTIP_HIDE_DELAY_MS)
  }
  const hideNow = () => {
    cancelHide()
    setHovered(false)
  }
  const portalRoot = typeof document === 'undefined' ? null : document.body
  return (
    <>
      <UpdateButton
        buttonRef={buttonRef} snapshot={snapshot}
        label={label} busy={actionBusy} onClick={activate}
        tooltipId={hovered && !confirming ? tooltipId : undefined}
        onMouseEnter={showTooltip} onMouseLeave={hideSoon}
        onFocus={showTooltip} onBlur={hideNow}
      />
      {portalRoot && hovered && !confirming && anchor && createPortal(
        <div id={tooltipId} role="tooltip" onMouseEnter={cancelHide} onMouseLeave={hideSoon}
          className="fixed z-[120] w-max break-words [overflow-wrap:anywhere] rounded-md bg-surface-panel px-2 py-1 text-[11px] font-normal leading-4 text-text-secondary shadow-sm"
          style={{ top: `${anchor.top}px`, right: `${anchor.right}px`, maxWidth: 'min(15rem, calc(100vw - 16px))', maxHeight: `calc(100vh - ${anchor.top + 8}px)`, overflowY: 'auto' }}
        >{label}</div>, portalRoot,
      )}
      {portalRoot && confirming && createPortal(
        <UpdateInstallConfirmation status={status} onConfirm={() => void invoke(true)} onCancel={() => {
          setConfirming(false)
          buttonRef.current?.focus()
        }} />, portalRoot,
      )}
    </>
  )
}
