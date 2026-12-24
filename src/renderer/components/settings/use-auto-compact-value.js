import React from 'react'
import { floorCompactTokenLimit, formatAutoCompactDraft, parseAutoCompactValue } from '../../../common/chat/auto-compact-setting.mjs'

const KEY = 'settings:blocks.autoCompact'

// One provider's "compact at" value as the user edits it, shared by the settings row and the
// context meter. Saves run one at a time and always send the newest choice, compared with the
// value last stored. An edit counter tells a settled save apart from a newer edit, which it
// must not overwrite. With `enforce`, the field shows the value in force on this model: a saved
// value above `maxTokens` reads as `maxTokens`, and a refused entry goes back to it.
export default function useAutoCompactValue({ providerId, value, t, maxTokens = 0, formatTokens = String,
  enforce = false, formatDraft = formatAutoCompactDraft }) {
  const saved = Number(value) || 0
  const shown = (tokens) => formatDraft(enforce && maxTokens > 0 && tokens > maxTokens ? maxTokens : tokens)
  const [draft, setDraft] = React.useState(shown(saved))
  const [preview, setPreview] = React.useState(null)
  const [committed, setCommitted] = React.useState(null)
  const [error, setError] = React.useState('')
  const storedRef = React.useRef(saved)
  const queuedRef = React.useRef(null)
  const savingRef = React.useRef(false)
  const editRef = React.useRef(0)
  const committedEditRef = React.useRef(0)
  const showStoredUnlessEdited = () => {
    if (editRef.current !== committedEditRef.current) return
    setDraft(shown(storedRef.current))
    setPreview(null)
  }
  // The latest reset, so a new saved value or a different model's limit redraws the field.
  const showStoredRef = React.useRef(showStoredUnlessEdited)
  showStoredRef.current = showStoredUnlessEdited
  React.useEffect(() => {
    if (savingRef.current || queuedRef.current !== null) return
    storedRef.current = saved
    showStoredRef.current()
  }, [saved, maxTokens])
  const drain = async () => {
    if (savingRef.current) return
    savingRef.current = true
    try {
      while (queuedRef.current !== null) {
        const tokens = queuedRef.current
        queuedRef.current = null
        if (tokens === storedRef.current) continue
        try {
          await window.addom.settings.setProviderRuntimeSettings(providerId, { autoCompactTokenLimit: tokens })
          storedRef.current = tokens
        } catch {
          queuedRef.current = null
          setError(t(`${KEY}.saveFailed`, { defaultValue: 'Could not save. Try again.' }))
        }
      }
    } finally {
      savingRef.current = false
      setCommitted(null)
      showStoredRef.current()
    }
  }
  const save = (tokens) => {
    setError('')
    committedEditRef.current = editRef.current
    queuedRef.current = tokens
    setCommitted(tokens)
    void drain()
  }
  // Leaving the field without an edit saves nothing: what it shows may be the enforced value, not the saved one.
  const refuse = (message) => {
    setError(message)
    committedEditRef.current = editRef.current
    setDraft(shown(storedRef.current))
  }
  const commitDraft = () => {
    if (editRef.current === committedEditRef.current) return
    const parsed = parseAutoCompactValue(draft)
    if (!parsed.ok) {
      setError(t(`${KEY}.invalid`, { defaultValue: 'Enter a token count from 4k to 2m, such as 300k, or leave it empty for the default.' }))
      return
    }
    // Above the latest point the model can compact at, a value would only be held to that point, so it is refused.
    if (parsed.kind === 'set' && maxTokens > 0 && parsed.tokens > maxTokens) {
      refuse(t('core:slashCommands.autoCompact.aboveWindow', {
        tokens: formatTokens(parsed.tokens),
        max: formatTokens(floorCompactTokenLimit(maxTokens)),
      }))
      return
    }
    save(parsed.kind === 'set' ? parsed.tokens : 0)
  }
  // A new edit replaces the last refusal; it is checked again when committed.
  const editDraft = (text) => { editRef.current += 1; setError(''); setDraft(text) }
  const cancelDraft = () => {
    setError('')
    committedEditRef.current = editRef.current
    setDraft(shown(storedRef.current))
    setPreview(null)
  }
  const previewTokens = (tokens) => {
    editRef.current += 1
    setPreview(tokens)
    setDraft(formatAutoCompactDraft(tokens))
  }
  return { saved, draft, preview, committed, error, shownTokens: preview ?? committed ?? saved, editDraft, previewTokens, save, commitDraft, cancelDraft }
}
