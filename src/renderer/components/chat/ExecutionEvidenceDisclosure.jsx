import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import ExecutionToolRowLabel, { ExecutionRowMeta } from './ExecutionToolRowLabel.jsx'
import ProjectFileReferenceLink from './ProjectFileReferenceLink.jsx'
import StepImage from './StepImage.jsx'
import CommandEvidenceCard from './CommandEvidenceCard.jsx'
import { formatEvidenceDuration } from './evidence-duration.mjs'
import ExecutionStatusMark, { ExecutionRowCaret } from './ExecutionStatusMark.jsx'
import { useExecutionRowOpen } from './execution-open-rows.mjs'
import { currentSelectionText, shouldRowClickToggle } from './row-toggle-click.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

const NAVIGABLE_FILE_TOOL_KINDS = new Set(['file_read', 'file_outline', 'file_write', 'file_edit'])
// A read, write or edit that succeeded saw the file, so its link needs no presence check.
const SUCCEEDED_STATES = new Set(['succeeded', 'done', 'completed', 'success'])
const IDENTITY_TOOLTIP_HOVER_DELAY_MS = 900

function resolveEvidenceFileReference(item = {}) {
  const toolKind = String(item?.toolKind || '').trim().toLowerCase()
  if (!NAVIGABLE_FILE_TOOL_KINDS.has(toolKind)) return null
  // An attached file read through read_source is not a project file, so its name opens nothing.
  if (String(item?.toolName || '').trim().toLowerCase() === 'read_source') return null
  const filePath = String(item?.expandedEvidence?.input || '').trim()
  if (!filePath) return null
  const leaf = filePath
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .pop()
    ?.replace(/(?::\d+|#L\d+)$/i, '') || ''
  if (!/^(?:[^/\s.][^/\s]*\.[a-z0-9][a-z0-9._-]*|\.[a-z0-9][a-z0-9._-]*)$/i.test(leaf)) return null
  return {
    filePath,
    label: String(item?.identity || leaf).trim() || leaf,
    ...(Number(item?.targetLine) > 0 ? { line: Number(item.targetLine) } : {}),
    ...(Number(item?.targetColumn) > 0 ? { column: Number(item.targetColumn) } : {}),
  }
}

function EvidenceToolRowLabel({ item = {}, fileReference = null }) {
  if (!fileReference) {
    return (
      <ExecutionToolRowLabel
        label={item.label}
        verb={item.verb}
        identity={item.identity}
        suffix={item.identitySuffix}
        identityMono={item.toolKind === 'command'}
      />
    )
  }
  const suffix = String(item?.identitySuffix || '').trim()
  return (
    <span className="chat-typo-exec-row-label min-w-0 truncate">
      <span className="chat-typo-exec-row-verb text-text-tertiary">{item.verb}</span>
      {' '}
      <ProjectFileReferenceLink
        filePath={fileReference.filePath}
        line={fileReference.line}
        column={fileReference.column}
        label={fileReference.label}
        knownPresent={SUCCEEDED_STATES.has(String(item.state || '').toLowerCase())}
        missingClassName="chat-typo-exec-row-identity text-text-subtle"
        className="chat-typo-exec-row-identity inline-block max-w-full cursor-pointer truncate rounded-sm align-bottom text-text-subtle underline decoration-transparent underline-offset-2 outline-none transition-colors hover:text-text-secondary hover:decoration-current focus-visible:text-text-primary focus-visible:decoration-current"
      >
        {fileReference.label}
      </ProjectFileReferenceLink>
      {suffix ? <ExecutionRowMeta data-ui="execution-tool-range">{suffix}</ExecutionRowMeta> : null}
    </span>
  )
}

// Command output keeps its newest lines; the box opens on them, where a failure shows.
function scrollToNewest(node) {
  if (node) node.scrollTop = node.scrollHeight
}

export function EvidenceDetail({ sections = [] }) {
  const { t } = useRendererTranslation(['core'])
  if (!Array.isArray(sections) || sections.length === 0) return null
  const translate = (key, fallback, values) => (
    key ? t(key, { ...values, defaultValue: fallback }) : fallback
  )
  return (
    <div className="ml-5 mr-5 space-y-2 pb-2 pt-1 text-text-secondary" data-ui="execution-evidence-detail">
      {sections.map((section) => (
        <div key={String(section.key || section.label)} className="space-y-1">
          {section.label ? (
            <div className="chat-typo-exec-row-label text-text-tertiary">{translate(section.labelKey, section.label, section.labelValues)}</div>
          ) : null}
          {section.mono === false ? (
            <div className="chat-typo-exec-output-body text-text-secondary">
              {section.durationMs > 0 ? formatEvidenceDuration(section.durationMs) : translate(section.valueKey, section.value)}
            </div>
          ) : (
            <pre
              ref={String(section.key || '').startsWith('output:') ? scrollToNewest : undefined}
              data-ui="execution-evidence-output"
              className="exec-output-scroll chat-typo-exec-output-body max-h-56 overflow-auto whitespace-pre-wrap break-words font-mono text-text-primary"
            >
              {section.value}
            </pre>
          )}
        </div>
      ))}
    </div>
  )
}

// Every long command row has a tooltip, and a busy turn has hundreds of rows. The popover (with its
// anchor positioning) is mounted on the row's first hover or focus; until then a hidden span with the
// same id still describes the row for assistive technology.
function LazyIdentityTooltip({ mounted = false, id, anchor = '', open = false, value = '' }) {
  if (!id || !value) return null
  if (!mounted) return <span id={id} hidden>{value}</span>
  return <IdentityTooltip id={id} anchor={anchor} open={open} value={value} />
}

function IdentityTooltip({ id, anchor = '', open = false, value = '' }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    if (open !== element.matches(':popover-open')) element.togglePopover(open)
  }, [open])
  if (!id || !value) return null
  return (
    <span
      ref={ref}
      id={id}
      role="tooltip"
      popover="manual"
      data-ui="execution-command-tooltip"
      // In the top layer the timeline cannot clip it. It opens on the side of the row with more
      // room and caps its size to that side, so it stays inside the window. No gap to the row,
      // so the pointer can move in to select or scroll. Closed, a popover takes no layout and
      // stays in the document for the row's aria-describedby.
      style={{
        positionAnchor: anchor,
        positionArea: 'bottom span-right',
        positionTryFallbacks: 'flip-block',
        positionTryOrder: 'most-height',
        positionVisibility: 'anchors-visible',
        inset: 'auto',
        margin: '0 8px',
        maxHeight: 'min(10rem, 100%)',
        maxWidth: 'min(36rem, 100% - 16px)',
      }}
      className="w-max select-text overflow-y-auto overscroll-contain whitespace-pre-wrap break-words rounded-md border border-border-subtle bg-surface-raised px-2 py-1.5 font-mono text-[10px] leading-relaxed text-text-secondary shadow-md"
    >
      {value}
    </span>
  )
}

function ExecutionEvidenceDisclosure({ item = {}, nested = false }) {
  const [expanded, setExpanded] = useExecutionRowOpen(item?.id)
  const [identityTooltipOpen, setIdentityTooltipOpen] = useState(false)
  const [identityTooltipMounted, setIdentityTooltipMounted] = useState(false)
  const identityTooltipHoverTimerRef = useRef(null)
  const safeItemId = item?.id ? String(item.id).replace(/[^a-z0-9_-]/gi, '-') : ''
  const panelId = safeItemId ? `execution-evidence-${safeItemId}` : undefined
  const tooltipId = safeItemId ? `execution-command-tooltip-${safeItemId}` : undefined
  const sections = Array.isArray(item?.evidenceSections) ? item.evidenceSections : []
  const fileReference = resolveEvidenceFileReference(item)
  const fullIdentity = String(item?.fullIdentity || '').trim()
  const showIdentityTooltip = Boolean(
    tooltipId
    && fullIdentity
    && fullIdentity !== String(item?.identity || '').trim(),
  )
  const identityTooltipAvailable = showIdentityTooltip && !expanded
  const rowAnchor = identityTooltipAvailable ? `--execution-row-${safeItemId}` : undefined
  const rowAnchorStyle = rowAnchor ? { anchorName: rowAnchor } : undefined
  const clearIdentityTooltipHoverTimer = () => {
    if (identityTooltipHoverTimerRef.current === null) return
    clearTimeout(identityTooltipHoverTimerRef.current)
    identityTooltipHoverTimerRef.current = null
  }
  useEffect(() => () => clearIdentityTooltipHoverTimer(), [])
  const handlePointerEnter = () => {
    clearIdentityTooltipHoverTimer()
    if (!identityTooltipAvailable) return
    setIdentityTooltipMounted(true)
    identityTooltipHoverTimerRef.current = setTimeout(() => {
      identityTooltipHoverTimerRef.current = null
      setIdentityTooltipOpen(true)
    }, IDENTITY_TOOLTIP_HOVER_DELAY_MS)
  }
  const handlePointerLeave = () => {
    clearIdentityTooltipHoverTimer()
    setIdentityTooltipOpen(false)
  }
  const handleFocus = (event) => {
    clearIdentityTooltipHoverTimer()
    const focusTarget = event.target
    const focusIsKeyboardVisible = typeof focusTarget?.matches !== 'function'
      || focusTarget.matches(':focus-visible')
    if (identityTooltipAvailable && focusIsKeyboardVisible) {
      setIdentityTooltipMounted(true)
      setIdentityTooltipOpen(true)
    }
  }
  const handleBlur = (event) => {
    if (event.currentTarget.contains(event.relatedTarget)) return
    clearIdentityTooltipHoverTimer()
    setIdentityTooltipOpen(false)
  }
  const handleKeyDown = (event) => {
    if (event.key !== 'Escape') return
    clearIdentityTooltipHoverTimer()
    setIdentityTooltipOpen(false)
  }
  const handleToggle = () => {
    clearIdentityTooltipHoverTimer()
    setIdentityTooltipOpen(false)
    setExpanded((value) => !value)
  }
  const row = (
    <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
      <EvidenceToolRowLabel item={item} fileReference={fileReference} />
      <span className="flex shrink-0 items-center gap-1">
        {/* Beside the label, not in it: a long command would cut it off. */}
        {item.exitNote ? <span className="chat-typo-exec-row-meta" aria-hidden="true" data-ui="execution-exit-note">{item.exitNote}</span> : null}
        {item.expandable ? (
          <ExecutionRowCaret open={expanded} data-ui="execution-evidence-chevron" className="text-text-tertiary" />
        ) : null}
        <ExecutionStatusMark mark={item.statusMark} aria-hidden="true" />
      </span>
      {item.accessibleStatus ? <span className="sr-only">{item.accessibleStatus}</span> : null}
    </span>
  )

  if (item.imageId && !item.expandable) {
    return (
      <div data-ui="execution-evidence-row" className={nested ? 'pl-2' : ''}>
        <div className="flex min-h-7 items-center px-2 py-0.5">{row}</div>
        <StepImage imageId={item.imageId} label={item.label} />
      </div>
    )
  }

  if (!item.expandable) {
    return (
      <div
        className={`group relative flex min-h-7 items-center px-2 py-0.5 ${nested ? 'pl-4' : ''}`}
        data-ui="execution-evidence-row"
        style={rowAnchorStyle} onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onFocusCapture={handleFocus}
        onBlurCapture={handleBlur}
        onKeyDown={handleKeyDown}
      >
        {row}
        {identityTooltipAvailable ? (
          <LazyIdentityTooltip mounted={identityTooltipMounted} id={tooltipId} anchor={rowAnchor} open={identityTooltipOpen} value={fullIdentity} />
        ) : null}
      </div>
    )
  }

  if (fileReference) {
    return (
      <div
        data-ui="execution-evidence-row"
        className={`relative ${nested ? 'pl-2' : ''}`}
        style={rowAnchorStyle} onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onFocusCapture={handleFocus}
        onBlurCapture={handleBlur}
        onKeyDown={handleKeyDown}
      >
        {/* The file name opens the file; the rest of the row toggles the details, as rows
            without a file do. The chevron button stays the keyboard control. */}
        <div
          className="group flex min-h-7 w-full cursor-pointer items-center rounded-sm px-2 py-0.5 hover:bg-surface-panel/35 focus-within:bg-surface-panel/35"
          data-ui="execution-evidence-file-row"
          onClick={(event) => {
            if (shouldRowClickToggle(event, { selectionText: currentSelectionText() })) handleToggle()
          }}
        >
          <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
            <EvidenceToolRowLabel item={item} fileReference={fileReference} />
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-ui="execution-evidence-toggle"
                className="flex h-6 w-6 items-center justify-center rounded-sm text-text-tertiary opacity-0 outline-none transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                aria-label={item.label}
                aria-describedby={identityTooltipAvailable ? tooltipId : undefined}
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={handleToggle}
              >
                <ExecutionRowCaret open={expanded} />
              </button>
              <ExecutionStatusMark mark={item.statusMark} aria-hidden="true" />
            </span>
            {item.accessibleStatus ? <span className="sr-only">{item.accessibleStatus}</span> : null}
          </span>
        </div>
        {identityTooltipAvailable ? (
          <LazyIdentityTooltip mounted={identityTooltipMounted} id={tooltipId} anchor={rowAnchor} open={identityTooltipOpen} value={fullIdentity} />
        ) : null}
        {expanded ? <div id={panelId}><EvidenceDetail sections={sections} /></div> : null}
      </div>
    )
  }

  return (
    <div
      data-ui="execution-evidence-row"
      className={`relative ${nested ? 'pl-2' : ''}`}
      style={rowAnchorStyle} onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onFocusCapture={handleFocus}
      onBlurCapture={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <button
        type="button"
        data-ui="execution-evidence-toggle"
        className="group flex min-h-7 w-full items-center rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
        aria-expanded={expanded}
        aria-controls={panelId}
        aria-describedby={identityTooltipAvailable ? tooltipId : undefined}
        onClick={handleToggle}
      >
        {row}
      </button>
      {identityTooltipAvailable ? (
        <LazyIdentityTooltip mounted={identityTooltipMounted} id={tooltipId} anchor={rowAnchor} open={identityTooltipOpen} value={fullIdentity} />
      ) : null}
      {expanded ? (
        <div id={panelId}>
          {item.toolKind === 'command' ? <CommandEvidenceCard sections={sections} /> : <EvidenceDetail sections={sections} />}
        </div>
      ) : null}
      {item.imageId ? <StepImage imageId={item.imageId} label={item.label} /> : null}
    </div>
  )
}

// Memoized: it re-renders only when its props change (React memo, compared with Object.is).
export default memo(ExecutionEvidenceDisclosure)
