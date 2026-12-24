import { useState } from 'react'
import { useRendererTranslation } from '../../../i18n/use-renderer-translation.mjs'

const LONG_PASSAGE_CHARS = 320
const OPENING_CHARS = 120

function openingOf(text) {
  const cut = text.lastIndexOf(' ', OPENING_CHARS)
  return `${text.slice(0, cut > 0 ? cut : OPENING_CHARS).trimEnd()}…`
}

/** Text the last revision took out of a plan. A long passage shows its opening until asked for the rest. */
export default function PlanRemovedText({ text = '' }) {
  const { t } = useRendererTranslation(['core'])
  const [open, setOpen] = useState(false)
  if (text.length <= LONG_PASSAGE_CHARS) return <del data-plan-removed="true">{text}</del>
  return (
    <span data-plan-removed="true">
      <del data-plan-removed="true">{open ? text : openingOf(text)}</del>{' '}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        data-ui="plan-removed-text-toggle"
        className="rounded px-1 text-xs text-text-tertiary outline-none hover:bg-surface-panel hover:text-text-primary focus-visible:ring-1 focus-visible:ring-accent"
      >
        {open
          ? t('core:chat.userMessage.showLess', { defaultValue: 'Show less' })
          : t('core:companionDock.document.showRemovedText', { defaultValue: 'Show removed text' })}
      </button>
    </span>
  )
}
