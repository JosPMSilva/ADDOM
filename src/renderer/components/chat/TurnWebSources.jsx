import React, { useId, useMemo, useState } from 'react'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import Icon from '../ui/Icon.jsx'
import ProjectFileReferenceLink from './ProjectFileReferenceLink.jsx'
import { collectTurnWebSources } from './turn-web-sources.mjs'

function SourceList({ heading, sources }) {
  const headingId = useId()
  if (sources.length === 0) return null
  return (
    <div>
      <p id={headingId} className="mb-1 text-text-tertiary">{heading}</p>
      <ul aria-labelledby={headingId} className="m-0 list-none space-y-0.5 p-0">
        {sources.map((source) => (
          <li key={source.url} className="flex min-w-0">
            <ProjectFileReferenceLink
              href={source.url}
              label={source.url}
              title={source.url}
              className="min-w-0 truncate rounded-sm text-text-secondary hover:text-text-primary hover:underline"
              fallbackTag="span"
              markAsExternalUrl
            >
              {source.host}<span className="text-text-tertiary">{source.path}</span>
            </ProjectFileReferenceLink>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The web pages behind an answer, folded to one line under it. */
export default function TurnWebSources({ activities = [] }) {
  const { t } = useRendererTranslation(['core'])
  const { opened, found } = useMemo(() => collectTurnWebSources(activities), [activities])
  const [open, setOpen] = useState(false)
  const listId = useId()
  const count = opened.length || found.length
  if (count === 0) return null
  return (
    <div data-ui="turn-web-sources" className={`text-xs${open ? ' w-full' : ''}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        className="-ml-1.5 inline-flex h-6 items-center gap-1.5 rounded-md px-1.5 text-text-secondary hover:bg-surface-panel hover:text-text-primary"
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="globe" size={13} />
        <span>{t('core:webSources.title', { defaultValue: 'Sources' })}</span>
        <span className="tabular-nums text-text-tertiary">{count}</span>
        <Icon name={open ? 'caret-down' : 'caret-right'} size={11} />
      </button>
      <div id={listId} hidden={!open} className="mt-1 max-h-72 space-y-3 overflow-y-auto rounded-lg border border-surface-border bg-surface-panel px-3 py-2">
        {open ? (
          <>
            <SourceList heading={t('core:webSources.opened', { defaultValue: 'Pages opened' })} sources={opened} />
            <SourceList heading={t('core:webSources.found', { defaultValue: 'Search results' })} sources={found} />
          </>
        ) : null}
      </div>
    </div>
  )
}
