import React, { useEffect, useState } from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { requestAppConfirm } from '../../store/useAppStore.js'
import useVaultStore from '../../store/useVaultStore.js'
import Icon from '../ui/Icon.jsx'
import { getLogoUrl } from '../../utils/model-logos.js'
import {
  providerHasStoredApiKey,
  providerUsesOpenAIPlanAuth,
} from '../../../common/api-clients/provider-credential-state.mjs'
import {
  ACCOUNT_ROW_LINES, ACCOUNT_ROW_WITH_ACCESS, PROVIDER_LOGO_SIZE, PROVIDER_ROW_ACTION_SLOT, PROVIDER_ROW_ICON_BUTTON, PROVIDER_ROW_TEXT_LINK,
} from './provider-row-layout.mjs'
import ProviderNameCell from './ProviderNameCell.jsx'
import AuthMethodToggle from './AuthMethodToggle.jsx'
import ApiKeyField from './ApiKeyField.jsx'
import LMStudioLogo from '../ui/LMStudioLogo.jsx'
import OpenAIPlanAccountLines from './OpenAIPlanAccountLines.jsx'
import { isOpenAIPlanLoginPending } from './openai-plan-login.mjs'

// OpenAI's usage dashboard: a normal key cannot read its spend (the Usage and Costs APIs need an
// organization admin key), so the row links there instead.
const OPENAI_USAGE_URL = 'https://platform.openai.com/usage'
const KEY_CHECK_TONE = { works: 'text-text-secondary', rejected: 'text-danger-soft', unreachable: 'text-text-muted' }

// Whether the saved OpenAI key works, checked when the row shows a saved key or the key changes.
function useOpenAIKeyCheck(enabled, keyHint) {
  const [check, setCheck] = useState(null)
  useEffect(() => {
    if (!enabled) { setCheck(null); return undefined }
    let live = true
    Promise.resolve(window.addom?.vault?.checkKey?.('openai'))
      .then((result) => { if (live) setCheck(result || null) })
      .catch(() => { if (live) setCheck({ status: 'unreachable' }) })
    return () => { live = false }
  }, [enabled, keyHint])
  return check
}

function StandardSettingsApiKeyRow({ provider, onSave, onDelete, onSetAuthMethod, extraContent = null }) {
  const t = useSettingsTranslator(['settings', 'core'])
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const openAIPlanState = useVaultStore((state) => state.openAIPlanState)

  const logoUrl = getLogoUrl(provider.logoPath)
  const computedFallbackName = provider.noKeyRequired ? "cube" : "cloud"
  const providerId = String(provider?.id || '').trim().toLowerCase()
  const isOpenAIProvider = providerId === 'openai'
  const usesPlanAuth = isOpenAIProvider && providerUsesOpenAIPlanAuth(provider)
  const planActive = openAIPlanState?.accounts?.find((account) => account.active) || null
  const hasStoredApiKey = providerHasStoredApiKey(provider)
  const keyCheck = useOpenAIKeyCheck(isOpenAIProvider && hasStoredApiKey && !usesPlanAuth, provider.apiKeyHint)
  const rowStatus = usesPlanAuth
    ? planActive?.status === 'connected'
      ? { tone: 'on', label: t('settings:blocks.apiKeys.status.connected', { defaultValue: 'Connected' }) }
      : isOpenAIPlanLoginPending(openAIPlanState?.activeLogin)
        ? { tone: 'pending', label: t('settings:blocks.apiKeys.status.signingIn', { defaultValue: 'Signing in' }) }
        : { tone: 'off', label: t('settings:blocks.apiKeys.status.notConnected', { defaultValue: 'Not connected' }) }
    : hasStoredApiKey
      ? { tone: 'on', label: t('settings:blocks.apiKeys.status.keySaved', { defaultValue: 'Key saved' }) }
      : { tone: 'off', label: t('settings:blocks.apiKeys.status.notSet', { defaultValue: 'Not set' }) }

  if (provider.noKeyRequired) {
    const running = provider.localAvailable
    const modelCount = provider.models?.length ?? 0
    // The Local group heading already says these run locally, so the row names just the app.
    const appName = String(provider.name || '').replace(/\s*\(local\)\s*$/i, '') || provider.name
    return (
      <div id={`settings-provider-${provider.id}`} data-ui="settings-provider-credential-row" className="border-b border-divider py-3 last:border-b-0">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <ProviderNameCell
            logo={provider.id === 'lmstudio' ? <LMStudioLogo className={PROVIDER_LOGO_SIZE} /> : logoUrl ? (
              <img src={logoUrl} alt={`${provider.name} logo`} className={`${PROVIDER_LOGO_SIZE} object-contain dark:invert opacity-90`} />
            ) : (
              <Icon name={computedFallbackName} className="text-accent-muted" size={14} />
            )}
            name={appName}
            status={running
              ? t('settings:blocks.apiKeys.status.running', { defaultValue: 'Running' })
              : t('settings:blocks.apiKeys.localProvider.notRunning', { defaultValue: 'Not running' })}
            tone={running ? 'on' : 'off'}
          />
          <div className="flex min-h-8 min-w-0 flex-1 items-center justify-end">
            <div className={PROVIDER_ROW_ACTION_SLOT}>
              {running ? (
                <span className="px-2 text-[12px] text-text-secondary">
                  {t('settings:blocks.apiKeys.localProvider.modelCount', { defaultValue: 'Models: {{total}}', total: modelCount })}
                </span>
              ) : null}
              {provider.keyUrl && !running ? (
                <button
                  type="button"
                  onClick={() => window.addom.shell.openExternal(provider.keyUrl)}
                  className={PROVIDER_ROW_TEXT_LINK}
                >
                  {t('settings:blocks.apiKeys.localProvider.downloadTitle', { defaultValue: 'Download {{name}}', name: appName })}
                  <Icon name="arrow-up-right" size={11} />
                </button>
              ) : null}
            </div>
          </div>
        </div>
        {extraContent ? (
          <div className="mt-2 border-t border-divider pt-2">
            {extraContent}
          </div>
        ) : null}
      </div>
    )
  }

  const handleSave = async () => {
    if (!value.trim()) return
    setSaving(true)
    try {
      await onSave(value.trim())
      setValue('')
      setEditing(false)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    const ok = await requestAppConfirm({
      title: t('settings:blocks.apiKeys.removeDialog.title', { defaultValue: 'Remove API Key' }),
      message: t('settings:blocks.apiKeys.removeDialog.message', { defaultValue: 'Remove API key for {{name}}?', name: provider.name }),
      confirmLabel: t('settings:blocks.apiKeys.removeDialog.confirm', { defaultValue: 'Remove Key' }),
      cancelLabel: t('core:common.cancel', { defaultValue: 'Cancel' }),
      tone: 'danger',
    })
    if (!ok) return
    await onDelete()
  }

  const handleSetAuthMethod = async (nextAuthMethod) => {
    if (typeof onSetAuthMethod !== 'function' || saving) return
    const normalizedNextMethod = String(nextAuthMethod || '').trim().toLowerCase()
    if (!normalizedNextMethod || normalizedNextMethod === provider.authMethod) return
    setSaving(true)
    try {
      await onSetAuthMethod(normalizedNextMethod)
      setEditing(false)
      setValue('')
    } finally {
      setSaving(false)
    }
  }

  const apiKeyContent = (!hasStoredApiKey || editing) ? (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <ApiKeyField
        value={value}
        onChange={setValue}
        onSave={handleSave}
        saving={saving}
        autoFocus={editing}
        placeholder={provider.keyHint || t('settings:blocks.apiKeys.apiKeyInput.placeholder', { defaultValue: 'Paste your API key...' })}
        inputLabel={t('settings:blocks.apiKeys.apiKeyInput.inputLabel', { defaultValue: '{{name}} API key', name: provider.name })}
        saveLabel={t('settings:blocks.apiKeys.apiKeyInput.saveFor', { defaultValue: 'Save {{name}} key', name: provider.name })}
        saveTitle={t('settings:blocks.apiKeys.apiKeyInput.save', { defaultValue: 'Save key' })}
      />
      {editing ? (
        <button
          onClick={() => { setEditing(false); setValue('') }}
          aria-label={t('core:common.cancel', { defaultValue: 'Cancel' })}
          title={t('core:common.cancel', { defaultValue: 'Cancel' })}
          className="flex size-7 shrink-0 items-center justify-center rounded-md border border-surface-border bg-surface-panel p-1.5 text-text-secondary transition-colors hover:border-border-hover hover:text-text-primary"
        >
          <Icon name="x" size={14} />
        </button>
      ) : null}
      {/* Row actions sit before Get key, so Get key ends every row at the same edge. */}
      {extraContent}
      {!editing && provider.keyUrl ? (
        <button
          type="button"
          onClick={() => window.addom.shell.openExternal(provider.keyUrl)}
          title={t('settings:blocks.apiKeys.apiKeyInput.getKeyTitle', { defaultValue: 'Get API key from {{name}}', name: provider.name })}
          className={PROVIDER_ROW_TEXT_LINK}
        >
          {t('settings:blocks.apiKeys.apiKeyInput.getKey', { defaultValue: 'Get key' })}
          <Icon name="arrow-up-right" size={11} />
        </button>
      ) : null}
    </div>
  ) : (
    <div className="flex min-w-0 flex-1 items-center justify-between">
      {/* Only the key's prefix and last four characters reach the renderer, to tell keys apart. */}
      <div className="flex min-w-0 items-center gap-2 text-[11px]">
        <span data-ui="api-key-hint" className="truncate font-mono text-[12px] text-text-secondary" title={t('settings:blocks.apiKeys.keyHintTitle', { defaultValue: 'Saved key' })}>
          {provider.apiKeyHint || '••••••••'}
        </span>
        {keyCheck?.status && KEY_CHECK_TONE[keyCheck.status] ? (
          <span data-ui="api-key-check" data-status={keyCheck.status} className={`shrink-0 ${KEY_CHECK_TONE[keyCheck.status]}`}>
            {'· '}
            {keyCheck.status === 'works'
              ? t('settings:blocks.apiKeys.keyCheck.works', { defaultValue: 'Set' })
              : keyCheck.status === 'rejected'
                ? t('settings:blocks.apiKeys.keyCheck.rejected', { defaultValue: 'Rejected by OpenAI' })
                : t('settings:blocks.apiKeys.keyCheck.unreachable', { defaultValue: 'Could not check' })}
          </span>
        ) : null}
      </div>
      <div className="ml-2 flex shrink-0 items-center gap-2">
        {isOpenAIProvider ? (
          <button
            type="button"
            onClick={() => window.addom.shell.openExternal(OPENAI_USAGE_URL)}
            title={t('settings:blocks.apiKeys.usageTitle', { defaultValue: 'See usage and spend on OpenAI' })}
            className={PROVIDER_ROW_TEXT_LINK}
          >
            {t('settings:blocks.apiKeys.usage', { defaultValue: 'Usage' })}
            <Icon name="arrow-up-right" size={11} />
          </button>
        ) : null}
        {saved ? <span className="mr-2 text-[11px] font-medium text-text-secondary">{t('settings:blocks.apiKeys.saved', { defaultValue: 'Saved' })}</span> : null}
        {extraContent}
        <button aria-label={t('settings:blocks.apiKeys.replaceKeyFor', { defaultValue: 'Replace {{name}} key', name: provider.name })} title={t('settings:blocks.apiKeys.replaceKeyFor', { defaultValue: 'Replace {{name}} key', name: provider.name })} onClick={() => setEditing(true)} className={`${PROVIDER_ROW_ICON_BUTTON} text-text-secondary hover:bg-surface-panel hover:text-text-primary`}><Icon name="arrows-clockwise" size={14}/></button>
        <button aria-label={t('settings:blocks.apiKeys.removeKeyFor', { defaultValue: 'Remove {{name}} key', name: provider.name })} title={t('settings:blocks.apiKeys.removeKeyFor', { defaultValue: 'Remove {{name}} key', name: provider.name })} onClick={handleDelete} className={`${PROVIDER_ROW_ICON_BUTTON} text-danger-soft hover:bg-surface-panel hover:text-danger-softer`}><Icon name="trash" size={14}/></button>
      </div>
    </div>
  )

  return (
    <div id={`settings-provider-${provider.id}`} data-ui="settings-provider-credential-row" className="border-b border-divider py-3 last:border-b-0">
      {/* Name, route switch, account text and actions share one centre line, like every settings row. */}
      <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
        <ProviderNameCell
          logo={logoUrl ? (
            <img src={logoUrl} alt={`${provider.name} logo`} className="w-4 h-4 object-contain dark:invert opacity-90" />
          ) : (
            <Icon name={computedFallbackName} className="text-accent-muted" size={16} />
          )}
          name={provider.name}
          status={rowStatus.label}
          tone={rowStatus.tone}
        />

        {isOpenAIProvider ? (
          // The toggle picks the route chats use, and the route's own credential sits beside it on one line.
          // The image key note on the plan route sits under the Accounts card (OpenAIImageKeyNote).
          <div className={ACCOUNT_ROW_WITH_ACCESS}>
            <div data-ui="openai-access-row" className="flex items-center">
              <AuthMethodToggle
                label={t('settings:blocks.apiKeys.accessMethod.label', { defaultValue: 'Sign in with' })}
                value={usesPlanAuth ? 'chatgpt_plan' : 'api_key'}
                onChange={handleSetAuthMethod}
                disabled={saving}
                options={[
                  { value: 'chatgpt_plan', label: t('settings:blocks.apiKeys.accessMethod.chatgptPlan', { defaultValue: 'ChatGPT plan' }) },
                  { value: 'api_key', label: t('settings:blocks.apiKeys.accessMethod.apiKey', { defaultValue: 'API key' }) },
                ]}
              />
            </div>
            {usesPlanAuth ? (
              <div className={ACCOUNT_ROW_LINES}>
                <OpenAIPlanAccountLines t={t} />
              </div>
            ) : (
              <div data-ui="openai-api-key-row" className="flex min-h-8 min-w-[260px] flex-1 items-center">{apiKeyContent}</div>
            )}
          </div>
        ) : (
          <div className="min-w-0 flex-1">{apiKeyContent}</div>
        )}
      </div>
    </div>
  )
}

export default function SettingsApiKeyRow(props) {
  return <StandardSettingsApiKeyRow {...props} />
}
