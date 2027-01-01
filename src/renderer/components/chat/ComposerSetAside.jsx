import React from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import { shortcutLabel } from '../../utils/keyboard-shortcut-input.mjs'
import Icon from '../ui/Icon.jsx'
import IconButton from '../ui/IconButton.jsx'
import { composerChipTitle } from './composer-chips.mjs'
import { promptPreview } from './prompt-history.mjs'

/** One line for a draft: its text, or what it holds when nothing was typed. */
function draftPreview({ text = '', blocks = [], roleTargets = [], images = [] }) {
  return promptPreview({ text, attachments: images })
    || [...blocks.map((block) => composerChipTitle(block)), ...roleTargets.map((role) => role.name)].filter(Boolean).join(', ')
}

/** The drafts set aside in this chat, above the message box until they are put back or discarded. */
export default function ComposerSetAside({ setAside = null }) {
  const { t } = useRendererTranslation(['core'])
  const drafts = setAside?.drafts || []
  if (!drafts.length) return null
  const last = drafts.at(-1)
  return (
    <section data-ui="composer-set-aside" aria-label={t('core:composerSetAside.region')}
      className="mb-2 overflow-hidden rounded-lg border border-surface-border bg-surface">
      <ul className="max-h-[min(7rem,20dvh)] overflow-y-auto overscroll-contain p-1">
        {drafts.map((draft, index) => (
          <li key={draft.id} className="flex min-h-7 items-center gap-2 pl-2 pr-0.5" data-ui="composer-set-aside-item">
            <span className="shrink-0 text-[11px] text-text-tertiary">{t('core:composerSetAside.label')}</span>
            <span className="min-w-0 flex-1 truncate text-[13px] text-text-secondary">{draftPreview(draft)}</span>
            <span className="flex shrink-0 items-center">
              <IconButton variant="quiet" onClick={() => setAside.discard(draft.id)}
                label={t('core:composerSetAside.discardItem', { index: index + 1 })} title={t('core:composerSetAside.discard')}>
                <Icon name="trash" size={13} />
              </IconButton>
              <IconButton variant="quiet" onClick={() => setAside.putBack(draft.id)}
                label={t('core:composerSetAside.putBackItem', { index: index + 1 })}
                title={draft === last ? `${t('core:composerSetAside.putBack')} (${shortcutLabel('composer.setAside')})` : t('core:composerSetAside.putBack')}>
                <Icon name="arrow-counter-clockwise" size={13} />
              </IconButton>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
