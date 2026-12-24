import React from 'react'
import Icon from '../ui/Icon.jsx'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useAppStore from '../../store/useAppStore.js'
import { CHAT_COMPANION_PREVIEW } from './chat-companion-state.mjs'
import { setBrowserPendingAddress } from './browser-pending-address.mjs'

/**
 * The empty panel's header field for the browser: an address opens it, other words search with
 * the chosen engine.
 */
export default function PanelOpenField() {
  const { t } = useRendererTranslation(['core'])
  const threadId = useAppStore((s) => s.activeThreadId) || ''
  const [text, setText] = React.useState('')
  const submit = (event) => {
    event.preventDefault()
    const value = text.trim()
    if (!value || !threadId) return
    const app = useAppStore.getState()
    const pages = app.chatCompanionViews.some((view) => view.type === CHAT_COMPANION_PREVIEW && view.threadId === threadId)
    // An open browser loads it at once; a new one loads it as soon as it is attached.
    if (pages) void window.addom?.browserPreview?.open?.(threadId, value)?.catch?.(() => {})
    else {
      setBrowserPendingAddress(threadId, value)
      app.openChatCompanionPreview(threadId)
    }
    setText('')
  }
  const label = t('core:panelLauncher.openField', { defaultValue: 'Search or enter a URL' })
  return (
    <form onSubmit={submit} className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md border border-divider bg-surface-panel/60 px-2 focus-within:border-accent" data-ui="panel-launcher-field">
      <Icon name="lucide:search" size={13} className="shrink-0 text-text-tertiary" />
      <input
        type="text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        disabled={!threadId}
        placeholder={label}
        aria-label={label}
        spellCheck={false}
        className="min-w-0 flex-1 bg-transparent text-xs text-text-primary outline-none placeholder:text-text-tertiary"
      />
    </form>
  )
}
