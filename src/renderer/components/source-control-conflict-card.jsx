import React from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import Icon from './ui/Icon.jsx'
import ActionButton from './ui/ActionButton.jsx'
import PointerMenu from './ui/PointerMenu.jsx'
import {
  buildConflictRows,
  conflictLineSides,
  conflictSideNames,
  isConflictReady,
  isFileChoice,
  ONE_SIDE_KINDS,
  keepBlockChoices,
  sideColor,
  splitConflictLines,
} from './source-control-conflicts.mjs'


const GUTTER = 'changes-diff-gutter select-none pr-1 text-right'
const NO_LIGATURES = { fontVariantLigatures: 'none' }

/** Small bars in a side's colour, leading a Keep… choice; both bars for keeping both. */
export function SideBars({ colors = [] }) {
  return (
    <span className="flex w-3.5 shrink-0 flex-col gap-[2px]" aria-hidden="true" data-ui="conflict-side-bars">
      {colors.map((color) => <span key={color} className="h-[3px] w-3 rounded-full" style={{ background: color }} />)}
    </span>
  )
}

// In the file view the button is exactly one code line high, so its row is no taller than the others.
const LINE_BUTTON = 'flex h-[18px] items-center rounded px-2 text-[11px] font-semibold leading-none text-text-primary ring-1 ring-inset ring-[color-mix(in_srgb,currentColor_45%,transparent)] bg-[color-mix(in_srgb,currentColor_16%,transparent)] transition-colors hover:bg-[color-mix(in_srgb,currentColor_28%,transparent)] disabled:opacity-50'

/** One button that opens the choices for a conflict; `choices` are PointerMenu items. `inLine`: on a code line. */
export function KeepMenuButton({ choices = [], disabled = false, inLine = false, onChoose }) {
  const { t } = useRendererTranslation(['core'])
  const [menu, setMenu] = React.useState(null)
  const label = t('core:sourceControl.conflict.keepMenu', { defaultValue: 'Keep…' })
  const Button = inLine ? 'button' : ActionButton
  return (
    <>
      <Button
        {...(inLine ? { type: 'button', className: LINE_BUTTON } : { size: 'xs', variant: 'secondary' })}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={Boolean(menu)}
        data-ui="conflict-keep"
        onClick={(event) => {
          if (menu) {
            setMenu(null)
            return
          }
          const box = event.currentTarget.getBoundingClientRect()
          setMenu({ point: { x: box.right, y: box.bottom + 4 }, alignEnd: true, trigger: event.currentTarget })
        }}
      >
        {label}
      </Button>
      {menu ? (
        <PointerMenu
          menu={menu}
          items={choices}
          label={label}
          dataUi="conflict-keep-menu"
          onClose={(restoreFocus) => {
            if (restoreFocus) menu?.trigger?.focus?.()
            setMenu(null)
          }}
          onSelect={(id) => {
            setMenu(null)
            onChoose?.(id)
          }}
        />
      ) : null}
    </>
  )
}

/**
 * The working file with its marker lines picked out and each side tinted (yours green, incoming
 * blue); a long file folds what lies between conflicts. Each region's opening marker carries its
 * Keep… menu.
 */
function ConflictFileView({ lines, markerLines, blocks = [], operation = null, names, pending = false, onKeep }) {
  const { t } = useRendererTranslation(['core'])
  const [openGaps, setOpenGaps] = React.useState(() => new Set())
  const rows = buildConflictRows(lines, markerLines, { blocks, openGaps })
  const lineSides = conflictLineSides(blocks)
  const blockAt = new Map(blocks.map((block) => [block.start, block]))
  const choices = keepBlockChoices(operation, names).map((choice) => ({
    id: choice.id,
    label: choice.name
      ? t('core:sourceControl.conflict.keepSide', { defaultValue: 'Keep {{side}}', side: choice.name })
      : t('core:sourceControl.conflict.keepBoth', { defaultValue: 'Keep both' }),
    lead: <SideBars colors={choice.colors} />,
  }))
  const tint = (side) => (side === 'ours' || side === 'theirs'
    ? { background: `color-mix(in srgb, ${sideColor(operation, side)} 17%, transparent)` }
    : undefined)
  const column = `calc(${String(lines.length).length}ch + 10px)`
  return (
    <div className="max-h-[360px] overflow-auto bg-surface-panel-alt font-mono text-[11px] leading-[18px]" data-ui="conflict-file">
      {rows.map((row) => (row.kind === 'gap' ? (
        <button
          key={row.key}
          type="button"
          onClick={() => setOpenGaps((current) => new Set(current).add(row.key))}
          className="group/gap flex h-7 w-full items-center font-sans text-[11.5px] text-text-tertiary transition-colors hover:bg-surface-selected hover:text-text-secondary dark:hover:bg-surface-panel"
          data-ui="changes-diff-gap"
        >
          <span aria-hidden="true" className="flex shrink-0 items-center justify-end pr-1 font-mono text-[11px] group-hover/gap:text-text-primary" style={{ width: column }}>
            <span className="flex w-[1ch] justify-center overflow-visible"><Icon name="lucide:unfold-vertical" size={13} /></span>
          </span>
          <span className="pl-2">{t('core:chat.changes.unchangedLines', { defaultValue: '{count, plural, one {# unchanged line} other {# unchanged lines}}', count: row.count })}</span>
        </button>
      ) : (
        <div
          key={row.key}
          className={`grid items-center whitespace-pre-wrap pr-3 ${row.kind === 'marker' ? 'bg-warning/10' : ''}`}
          style={{ gridTemplateColumns: `${column} minmax(0,1fr) auto`, ...(row.kind === 'marker' ? {} : tint(lineSides.get(row.number))) }}
          data-kind={row.kind}
          data-side={lineSides.get(row.number) || undefined}
        >
          <span className={GUTTER}>{row.number}</span>
          <span
            className={`min-w-0 select-text pl-2 [overflow-wrap:anywhere] ${row.kind === 'marker' ? 'text-warning' : lineSides.get(row.number) === 'base' ? 'text-text-tertiary' : 'text-text-primary'}`}
            style={row.kind === 'marker' ? NO_LIGATURES : undefined}
          >
            {row.text || ' '}
          </span>
          {blockAt.has(row.number) ? (
            <span className="pl-2 font-sans" data-ui="conflict-block-keep" data-block={blockAt.get(row.number).index}>
              <KeepMenuButton inLine disabled={pending} choices={choices} onChoose={(choice) => onKeep?.(blockAt.get(row.number).index, choice)} />
            </span>
          ) : <span />}
        </div>
      )))}
    </div>
  )
}

// The sentence keeps its word order in every language: the marker names go in as slots, then
// render as code.
const SLOT = '\u0001'
const MARKER_TEXT = Object.freeze({ open: '<<<<<<<', middle: '=======', close: '>>>>>>>' })
const MARKER_SLOTS = Object.freeze(Object.fromEntries(Object.keys(MARKER_TEXT).map((name) => [name, `${SLOT}${name}${SLOT}`])))

function withMarkers(sentence = '') {
  return String(sentence).split(SLOT).map((part, index) => (index % 2 === 1 && MARKER_TEXT[part]
    ? <code key={index} className="font-mono text-[11px]" style={NO_LIGATURES}>{MARKER_TEXT[part]}</code>
    : part))
}

/**
 * An open conflicted file: what happened in plain words, the file itself where it has text, and the
 * way out. Text conflicts are fixed in the file (by hand or by the agent), then marked resolved;
 * a delete/change or binary conflict is one choice in the Keep… menu. While an agent works (`busy`),
 * what would change the file waits; marking it resolved as it is does not.
 */
export function ConflictCard({ entry, detail, operation = null, pending = false, busy = false, onMarkResolved, onAskAgent, onKeepSide }) {
  const { t } = useRendererTranslation(['core'])
  const sides = conflictSideNames(operation, t)
  const say = (key, defaultValue, values = {}) => t(`core:sourceControl.conflict.${key}`, { defaultValue, ...values })
  const kind = String(detail?.conflictKind || entry?.conflictKind || '')
  const resolve = (choice, force = false) => onMarkResolved?.(entry, { choice, force })
  const markResolved = (enabled) => (
    <ActionButton size="xs" variant={enabled ? 'primary' : 'secondary'} disabled={!enabled || pending} onClick={() => resolve('keep')} data-ui="conflict-mark-resolved">
      {say('markResolved', 'Mark resolved')}
    </ActionButton>
  )

  let text = null
  let body = null
  let actions = null
  if (isFileChoice(entry) || kind === 'both_deleted') {
    const deletedByUs = kind === 'deleted_by_us'
    const oneSide = kind === 'added_by_us' ? sides.ours : kind === 'added_by_them' ? sides.theirs : ''
    text = kind === 'both_deleted'
      ? say('bothDeleted', 'Both sides deleted this file.')
      : oneSide
      ? say('oneSideOnly', 'Only {{side}} has this file, usually because of a rename. Keep it or delete it.', { side: oneSide })
      : say('deleteChange', '{{deleter}} deleted this file and {{changer}} changed it. Keep the changed file or delete it.', {
        deleter: deletedByUs ? sides.ours : sides.theirs,
        changer: deletedByUs ? sides.theirs : sides.ours,
      })
    actions = kind === 'both_deleted'
      ? (
        <ActionButton size="xs" variant="primary" disabled={pending || busy} onClick={() => resolve('delete')} data-ui="conflict-mark-resolved">
          {say('markResolved', 'Mark resolved')}
        </ActionButton>
      )
      : (
        <KeepMenuButton
          disabled={pending}
          onChoose={resolve}
          choices={[
            { id: 'keep', icon: 'file', label: say('keepFile', 'Keep the file') },
            { id: 'delete', icon: 'trash', label: say('deleteFile', 'Delete the file'), disabled: busy },
          ]}
        />
      )
  } else if (detail?.binary) {
    text = say('binary', 'Both sides changed this binary file. Keep one of them whole.')
    actions = (
      <KeepMenuButton
        disabled={pending || busy}
        onChoose={resolve}
        choices={[
          { id: 'ours', label: say('keepSide', 'Keep {{side}}', { side: sides.ours }), lead: <SideBars colors={[sideColor(operation, 'ours')]} /> },
          { id: 'theirs', label: say('keepSide', 'Keep {{side}}', { side: sides.theirs }), lead: <SideBars colors={[sideColor(operation, 'theirs')]} /> },
        ]}
      />
    )
  } else {
    const ready = isConflictReady(entry)
    const lines = splitConflictLines(detail?.previewContent)
    const blocks = Array.isArray(detail?.blocks) ? detail.blocks : []
    const shown = !detail?.tooLarge && detail?.hasWorktreeFile !== false && Boolean(detail?.previewContent)
    const markerCount = Array.isArray(entry?.conflictMarkerLines) ? entry.conflictMarkerLines.length : 0
    const left = shown ? blocks.length : Math.ceil(markerCount / 3)
    if (ready) text = say('ready', 'No conflict markers left. Check the file reads as you want, then mark it resolved.')
    else if (!shown) text = say('tooLarge', 'This file is too large to show here. Open it in the editor, keep what you want, delete the conflict markers, then mark it resolved.')
    else {
      text = withMarkers(say('text', 'Both sides changed the same lines. Keep what you want, delete the {{open}}, {{middle}} and {{close}} lines, then mark the file resolved.', MARKER_SLOTS))
    }
    body = shown ? (
      <ConflictFileView
        lines={lines}
        markerLines={entry?.conflictMarkerLines || []}
        blocks={blocks}
        operation={operation}
        names={sides}
        pending={pending || busy}
        onKeep={(index, choice) => onKeepSide?.(entry, { index, choice, hash: String(detail?.contentHash || '') })}
      />
    ) : null
    actions = (
      <>
        {ready ? null : (
          <ActionButton size="xs" variant="secondary" disabled={pending} onClick={() => onAskAgent?.(entry)} data-ui="conflict-ask-agent">
            {say('askAgent', 'Ask the agent')}
          </ActionButton>
        )}
        {/* A name only one side has (a rename) may not be wanted at all, whatever its text. */}
        {ONE_SIDE_KINDS.has(kind) ? (
          <ActionButton size="xs" variant="secondary" disabled={pending || busy} onClick={() => resolve('delete')} data-ui="conflict-delete-file">
            {say('deleteFile', 'Delete the file')}
          </ActionButton>
        ) : null}
        <span className="flex-1" />
        {ready ? null : (
          <span className="text-[11px] text-text-tertiary" data-ui="conflict-left">
            {say('left', '{count, plural, one {# conflict left} other {# conflicts left}}', { count: Math.max(1, left) })}
          </span>
        )}
        {markResolved(ready)}
      </>
    )
  }

  return (
    <div data-ui="source-control-conflict" data-conflict-kind={kind}>
      <p className="px-3 pb-2 pt-1 text-[12px] leading-[1.5] text-text-secondary">{text}</p>
      {body}
      {/* The way out sits at the right, where Mark resolved is on a text conflict. */}
      <div className={`flex flex-wrap items-center justify-end gap-2 px-3 pb-3 ${body ? 'pt-2' : 'pt-0'}`}>{actions}</div>
    </div>
  )
}
