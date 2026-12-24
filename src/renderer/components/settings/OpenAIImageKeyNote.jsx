import React, { useState } from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import ApiKeyField from './ApiKeyField.jsx'
import {
  providerHasStoredApiKey,
  providerUsesOpenAIPlanAuth,
} from '../../../common/api-clients/provider-credential-state.mjs'

// Under the Accounts card on the ChatGPT plan route: the plan cannot make images, so ADDOM makes
// them on the OpenAI API key. Without a key the note offers a field, so adding one never moves
// chats off the plan.
export default function OpenAIImageKeyNote({ providers = [], onSaveProviderKey = async () => {} }) {
  const t = useSettingsTranslator(['settings'])
  const [adding, setAdding] = useState(false)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const openai = (Array.isArray(providers) ? providers : []).find((provider) => provider?.id === 'openai')
  if (!openai || !providerUsesOpenAIPlanAuth(openai)) return null

  if (providerHasStoredApiKey(openai)) {
    return (
      <p data-ui="openai-image-key-note" className="text-center text-[12px] leading-[1.125rem] text-text-muted">
        {t('settings:blocks.apiKeys.chatgptPlan.imageKeySaved', { defaultValue: 'On the ChatGPT plan, image generation is billed to your saved OpenAI API key.' })}
      </p>
    )
  }

  const save = async () => {
    if (!value.trim()) return
    setSaving(true)
    try {
      await onSaveProviderKey('openai', value.trim())
      setValue('')
      setAdding(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div data-ui="openai-image-key-note" className="flex flex-col items-center gap-2 text-center text-[12px] leading-[1.125rem] text-text-muted">
      <p>
        {t('settings:blocks.apiKeys.chatgptPlan.imageKeyMissing', { defaultValue: 'On the ChatGPT plan, image generation needs an OpenAI API key and is billed to it. Chats stay on your plan.' })}
        {adding ? null : (
          <>
            {' '}
            <button type="button" onClick={() => setAdding(true)} className="font-medium text-text-secondary underline-offset-2 hover:text-text-primary hover:underline">
              {t('settings:blocks.apiKeys.chatgptPlan.addImageKey', { defaultValue: 'Add key' })}
            </button>
          </>
        )}
      </p>
      {adding ? (
        <div className="flex w-full max-w-sm items-center">
          <ApiKeyField
            value={value}
            onChange={setValue}
            onSave={save}
            saving={saving}
            autoFocus
            placeholder={openai.keyHint || 'sk-...'}
            inputLabel={t('settings:blocks.apiKeys.apiKeyInput.inputLabel', { defaultValue: '{{name}} API key', name: openai.name })}
            saveLabel={t('settings:blocks.apiKeys.apiKeyInput.saveFor', { defaultValue: 'Save {{name}} key', name: openai.name })}
            saveTitle={t('settings:blocks.apiKeys.apiKeyInput.save', { defaultValue: 'Save key' })}
          />
        </div>
      ) : null}
    </div>
  )
}
