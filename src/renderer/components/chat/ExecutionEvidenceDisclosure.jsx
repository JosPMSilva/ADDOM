import { memo } from 'react'
import ExecutionToolRowLabel, { ExecutionRowMeta, RUNNING_ROW_TEXT } from './ExecutionToolRowLabel.jsx'
import ProjectFileReferenceLink from './ProjectFileReferenceLink.jsx'
import StepImage from './StepImage.jsx'
import CommandEvidenceCard from './CommandEvidenceCard.jsx'
import { formatEvidenceDuration } from './evidence-duration.mjs'
import { RowHeading } from './LiveTurnTail.jsx'
import { ExecutionRowCaret } from './ExecutionStatusMark.jsx'
import { useExecutionRowOpen } from './execution-open-rows.mjs'
import { currentSelectionText, shouldRowClickToggle } from './row-toggle-click.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

const NAVIGABLE_FILE_TOOL_KINDS = new Set(['file_read', 'file_outline', 'file_write', 'file_edit'])
// A read, write or edit that succeeded saw the file, so its link needs no presence check.
const SUCCEEDED_STATES = new Set(['succeeded', 'done', 'completed', 'success'])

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
  const running = item.statusMark === '…'
  if (!fileReference) {
    return (
      <ExecutionToolRowLabel
        label={item.label}
        verb={item.verb}
        identity={item.identity}
        suffix={item.identitySuffix}
        identityMono={item.toolKind === 'command' && !item.namedByReason}
        running={running}
      />
    )
  }
  const suffix = String(item?.identitySuffix || '').trim()
  return (
    <span className={`chat-typo-exec-row-label min-w-0 truncate ${running ? RUNNING_ROW_TEXT : 'text-text-subtle'}`}>
      <span className={running ? undefined : 'chat-typo-exec-row-verb text-text-tertiary'}>{item.verb}</span>
      {' '}
      <ProjectFileReferenceLink
        filePath={fileReference.filePath}
        line={fileReference.line}
        column={fileReference.column}
        label={fileReference.label}
        knownPresent={SUCCEEDED_STATES.has(String(item.state || '').toLowerCase())}
        missingClassName={running ? '' : 'chat-typo-exec-row-identity text-text-subtle'}
        className={`${running ? '' : 'chat-typo-exec-row-identity text-text-subtle '}inline-block max-w-full cursor-pointer truncate rounded-sm align-bottom underline decoration-transparent underline-offset-2 outline-none transition-colors hover:text-text-secondary hover:decoration-current focus-visible:text-text-primary focus-visible:decoration-current`}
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

function ExecutionEvidenceDisclosure({ item = {}, nested = false }) {
  const [expanded, setExpanded] = useExecutionRowOpen(item?.id)
  const safeItemId = item?.id ? String(item.id).replace(/[^a-z0-9_-]/gi, '-') : ''
  const panelId = safeItemId ? `execution-evidence-${safeItemId}` : undefined
  const sections = Array.isArray(item?.evidenceSections) ? item.evidenceSections : []
  const fileReference = resolveEvidenceFileReference(item)
  const fullIdentity = String(item?.fullIdentity || '').trim()
  // The row's label is shortened; the open details already hold the whole text.
  const rowTitle = !expanded && fullIdentity && fullIdentity !== String(item?.identity || '').trim() ? fullIdentity : undefined
  const handleToggle = () => setExpanded((value) => !value)
  const row = (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <EvidenceToolRowLabel item={item} fileReference={fileReference} />
      <span className="flex shrink-0 items-center gap-1">
        {/* Beside the label, not in it: a long command would cut it off. */}
        {item.exitNote ? <span className="chat-typo-exec-row-meta" aria-hidden="true" data-ui="execution-exit-note">{item.exitNote}</span> : null}
        {item.expandable ? (
          <ExecutionRowCaret open={expanded} data-ui="execution-evidence-chevron" />
        ) : null}
      </span>
      {item.accessibleStatus ? <span className="sr-only">{item.accessibleStatus}</span> : null}
    </span>
  )

  if (item.imageId && !item.expandable) {
    return (
      <div data-ui="execution-evidence-row" className={nested ? 'pl-2' : ''}>
        <RowHeading><div className="flex min-h-7 items-center px-2 py-0.5">{row}</div></RowHeading>
        <StepImage imageId={item.imageId} label={item.label} />
      </div>
    )
  }

  if (!item.expandable) {
    return (
      <div
        className={`group relative ${nested ? 'pl-2' : ''}`}
        data-ui="execution-evidence-row"
        title={rowTitle}
        data-tooltip-slow=""
      >
        <RowHeading><div className="flex min-h-7 items-center px-2 py-0.5">{row}</div></RowHeading>
      </div>
    )
  }

  if (fileReference) {
    return (
      <div
        data-ui="execution-evidence-row"
        className={`relative ${nested ? 'pl-2' : ''}`}
        title={rowTitle}
        data-tooltip-slow=""
      >
        {/* The file name opens the file; the rest of the row toggles the details, as rows
            without a file do. The chevron button stays the keyboard control. */}
        <RowHeading><div
          className="group flex min-h-7 w-full cursor-pointer items-center rounded-sm px-2 py-0.5 hover:bg-surface-panel/35 focus-within:bg-surface-panel/35"
          data-ui="execution-evidence-file-row"
          onClick={(event) => {
            if (shouldRowClickToggle(event, { selectionText: currentSelectionText() })) handleToggle()
          }}
        >
          <span className="flex min-w-0 flex-1 items-center">
            <EvidenceToolRowLabel item={item} fileReference={fileReference} />
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-ui="execution-evidence-toggle"
                className="flex h-6 w-6 items-center justify-center rounded-sm outline-none"
                aria-label={item.label}
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={handleToggle}
              >
                <ExecutionRowCaret open={expanded} />
              </button>
            </span>
            {item.accessibleStatus ? <span className="sr-only">{item.accessibleStatus}</span> : null}
          </span>
        </div></RowHeading>
        {expanded ? <div id={panelId}><EvidenceDetail sections={sections} /></div> : null}
      </div>
    )
  }

  return (
    <div
      data-ui="execution-evidence-row"
      className={`relative ${nested ? 'pl-2' : ''}`}
    >
      <RowHeading><button
        type="button"
        data-ui="execution-evidence-toggle"
        className="group flex min-h-7 w-full items-center rounded-sm px-2 py-0.5 text-left outline-none transition-colors hover:bg-surface-panel/35"
        aria-expanded={expanded}
        aria-controls={panelId}
        title={rowTitle}
        data-tooltip-slow=""
        onClick={handleToggle}
      >
        {row}
      </button></RowHeading>
      {expanded ? (
        <div id={panelId}>
          {item.toolKind === 'command' || item.toolKind === 'command_check' ? <CommandEvidenceCard sections={sections} /> : <EvidenceDetail sections={sections} />}
        </div>
      ) : null}
      {item.imageId ? <StepImage imageId={item.imageId} label={item.label} /> : null}
    </div>
  )
}

// Memoized: it re-renders only when its props change (React memo, compared with Object.is).
export default memo(ExecutionEvidenceDisclosure)
