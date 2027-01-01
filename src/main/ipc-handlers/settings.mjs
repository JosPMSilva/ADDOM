import { pauseAgentAutomations } from '../automations/automation-store.mjs'
import { automationsChanged } from '../automations/automations.mjs'
import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import { ipcMain, BrowserWindow } from '../electron-api.mjs'
import { normalizeAutomationDailyLimit } from '../../common/automations/automation-record.mjs'
import { normalizePermissionMode } from '../../common/chat/permission-mode.mjs'
import { normalizeRiskyActionPolicy } from '../../common/chat/risky-action-policy.mjs'
import { isAutoCompactProvider } from '../../common/chat/auto-compact-setting.mjs'
import { isCatalogEffortProvider } from '../../common/api-clients/catalog-reasoning-effort.mjs'
import {
  getSettings,
  setSettingsPatch,
  normalizeMoaRoles,
} from '../settings.mjs'
import {
  normalizeComplianceMode,
  normalizeProviderTermsAcknowledgements,
} from '../../common/compliance/compliance-settings.mjs'
import { sendVersioned } from '../ipc/ipc-versioning.mjs'
import { normalizeChatTypographySettings } from '../../common/chat/chat-typography-settings.mjs'
import { normalizeModelCatalogVisibility } from '../../common/api-clients/model-catalog-visibility.mjs'
import { normalizeUiScalingSettings } from '../../common/ui/ui-scaling-settings.mjs'
import { normalizeUiZoomFactor } from '../../common/ui/application-zoom.mjs'
import { applyApplicationZoom } from '../application-zoom.mjs'
import { sanitizeBackgroundTonePatch } from '../../common/ui/background-tone-settings.mjs'
import { sanitizeAppearancePatch } from '../../common/ui/appearance-settings.mjs'
import { normalizeUiLocale } from '../../common/i18n/locale-config.mjs'
import { normalizeAgentSettings } from '../../common/agents/agent-settings.mjs'
import { restrictApprovalCommandRulesToExisting } from '../../common/chat/approval-command-rules.mjs'
import { applyNativeAppearanceSettings } from '../native-appearance.mjs'
import { updateSpellingLanguages } from '../spelling-languages.mjs'

const NORMAL_SETTINGS_TOP_LEVEL_KEYS = new Set([
  'agentSettings',
  'approvalCommandRules',
  'backgroundTone',
  'appearance',
  'browser',
  'automationDailyLimitHours',
  'chatTypography',
  'complianceMode',
  'inlineCompletionEnabled',
  'modelCatalogVisibility',
  'permissionMode',
  'providerTermsAcknowledgements',
  'riskyActionPolicy',
  'terminal',
  'turnEndNotificationsEnabled',
  'uiLocale',
  'uiScaling',
  'uiZoomFactor',
])

const BROWSER_NORMAL_KEYS = new Set(['blockedSites', 'keepCookies', 'searchEngine'])

const TERMINAL_NORMAL_KEYS = new Set([
  'copyOnSelection',
  'defaultCwdBehavior',
  'defaultShell',
  'fontFamily',
  'fontSize',
  'pasteConfirmationLineThreshold',
  'scrollback',
])


export function broadcastSettingsUpdate(payload = {}, windows) {
  const targets = Array.isArray(windows)
    ? windows
    : (typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : [])
  for (const win of targets) {
    if (!win?.webContents || win.webContents.isDestroyed()) continue
    sendVersioned(win.webContents, 'settings:updated', payload)
  }
}

function normalizeProviderAuthMethod(value) {
  const normalized = String(value || '').trim().toLowerCase()
  if (normalized === 'api_key' || normalized === 'chatgpt_plan') return normalized
  throw new Error('Unsupported OpenAI auth method.')
}

function rejectAdvancedSettingsPatch(rejectedKeys = []) {
  const normalized = Array.from(new Set(
    rejectedKeys
      .map((key) => String(key || '').trim())
      .filter(Boolean),
  )).sort()
  const message = normalized.length > 0
    ? `settings:set cannot mutate advanced or dedicated settings: ${normalized.join(', ')}`
    : 'settings:set cannot mutate advanced or dedicated settings.'
  const error = new Error(message)
  error.code = 'settings_set_rejected_keys'
  error.rejectedKeys = normalized
  throw error
}

function collectRejectedTerminalKeys(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return ['terminal']
  return Object.keys(input)
    .filter((key) => !TERMINAL_NORMAL_KEYS.has(key))
    .map((key) => `terminal.${key}`)
}

export function sanitizeNormalSettingsPatch(input) {
  const patch = {}
  const rejectedKeys = []
  if (!input || typeof input !== 'object') return { patch, rejectedKeys }

  for (const key of Object.keys(input)) {
    if (!NORMAL_SETTINGS_TOP_LEVEL_KEYS.has(key)) rejectedKeys.push(key)
  }

  if ('browser' in input) {
    const browser = input.browser
    if (!browser || typeof browser !== 'object' || Array.isArray(browser)) rejectedKeys.push('browser')
    else rejectedKeys.push(...Object.keys(browser).filter((key) => !BROWSER_NORMAL_KEYS.has(key)).map((key) => `browser.${key}`))
  }
  if ('terminal' in input) {
    rejectedKeys.push(...collectRejectedTerminalKeys(input.terminal))
  }

  if ('permissionMode' in input) {
    patch.permissionMode = normalizePermissionMode(input.permissionMode)
  }
  if ('uiLocale' in input) {
    patch.uiLocale = normalizeUiLocale(input.uiLocale)
  }
  if ('uiZoomFactor' in input) patch.uiZoomFactor = normalizeUiZoomFactor(input.uiZoomFactor)
  if ('riskyActionPolicy' in input) {
    patch.riskyActionPolicy = normalizeRiskyActionPolicy(input.riskyActionPolicy)
  }
  if ('approvalCommandRules' in input) {
    // The renderer may remove "always allow" rules but never add them; new rules come only
    // from an approval answered in the main process.
    patch.approvalCommandRules = restrictApprovalCommandRulesToExisting(
      input.approvalCommandRules,
      getSettings()?.approvalCommandRules,
    )
  }
  if ('automationDailyLimitHours' in input) patch.automationDailyLimitHours = normalizeAutomationDailyLimit(input.automationDailyLimitHours)
  if ('turnEndNotificationsEnabled' in input) patch.turnEndNotificationsEnabled = !!input.turnEndNotificationsEnabled
  if ('inlineCompletionEnabled' in input) {
    patch.inlineCompletionEnabled = !!input.inlineCompletionEnabled
  }
  if ('complianceMode' in input) {
    patch.complianceMode = normalizeComplianceMode(input.complianceMode, '')
  }
  if ('providerTermsAcknowledgements' in input) {
    patch.providerTermsAcknowledgements = normalizeProviderTermsAcknowledgements(input.providerTermsAcknowledgements)
  }
  if ('modelCatalogVisibility' in input && input.modelCatalogVisibility && typeof input.modelCatalogVisibility === 'object') {
    patch.modelCatalogVisibility = normalizeModelCatalogVisibility(input.modelCatalogVisibility)
  }
  if ('chatTypography' in input && input.chatTypography && typeof input.chatTypography === 'object') {
    patch.chatTypography = normalizeChatTypographySettings(input.chatTypography)
  }
  if ('uiScaling' in input && input.uiScaling && typeof input.uiScaling === 'object') {
    patch.uiScaling = normalizeUiScalingSettings(input.uiScaling)
  }
  if ('backgroundTone' in input && input.backgroundTone != null) {
    // Partial on purpose: the settings merge fills missing fields from current.
    patch.backgroundTone = sanitizeBackgroundTonePatch(input.backgroundTone)
  }
  if ('appearance' in input && input.appearance != null) {
    // Partial on purpose: the settings merge fills missing fields from current.
    patch.appearance = sanitizeAppearancePatch(input.appearance)
  }
  if ('agentSettings' in input) {
    patch.agentSettings = normalizeAgentSettings(input.agentSettings)
  }
  if ('terminal' in input && input.terminal && typeof input.terminal === 'object') {
    const terminalPatch = {}
    for (const key of TERMINAL_NORMAL_KEYS) {
      if (Object.prototype.hasOwnProperty.call(input.terminal, key)) {
        terminalPatch[key] = input.terminal[key]
      }
    }
    patch.terminal = terminalPatch
  }

  if ('browser' in input && input.browser && typeof input.browser === 'object') {
    // Partial on purpose: the settings merge fills missing fields from current.
    patch.browser = Object.fromEntries([...BROWSER_NORMAL_KEYS]
      .filter((key) => Object.prototype.hasOwnProperty.call(input.browser, key))
      .map((key) => [key, input.browser[key]]))
  }

  return { patch, rejectedKeys }
}

export function registerSettingsHandlers({ onUiLocaleChange = () => {} } = {}) {
  void updateSpellingLanguages()
  handleVersioned(ipcMain, 'settings:get', () => getSettings())

  handleVersioned(ipcMain, 'settings:set', async (event, { patch } = {}) => {
    const { patch: safePatch, rejectedKeys } = sanitizeNormalSettingsPatch(patch)
    if (rejectedKeys.length > 0) rejectAdvancedSettingsPatch(rejectedKeys)
    const agentsSetAutomations = getSettings().agentSettings.setAutomations
    const next = await setSettingsPatch(safePatch)
    if (agentsSetAutomations && !next.agentSettings.setAutomations) { pauseAgentAutomations(); automationsChanged() }
    if (Object.prototype.hasOwnProperty.call(safePatch, 'uiZoomFactor')) applyApplicationZoom(next.uiZoomFactor)
    if (
      Object.prototype.hasOwnProperty.call(safePatch, 'appearance')
      || Object.prototype.hasOwnProperty.call(safePatch, 'backgroundTone')
    ) {
      applyNativeAppearanceSettings(next.appearance, { backgroundTone: next.backgroundTone })
    }
    if (Object.prototype.hasOwnProperty.call(safePatch, 'uiLocale')) onUiLocaleChange()
    if (Object.prototype.hasOwnProperty.call(safePatch, 'uiLocale')) void updateSpellingLanguages()
    broadcastSettingsUpdate({
      changedKeys: Object.keys(safePatch),
      settings: next,
    })
    return next
  })

  handleVersioned(ipcMain, 'provider-auth:set-method', async (event, payload = {}) => {
    const source = payload && typeof payload === 'object' ? payload : {}
    const providerId = String(source.providerId || '').trim().toLowerCase()
    if (providerId !== 'openai') {
      throw new Error('Unsupported provider auth settings target.')
    }
    const authMethod = normalizeProviderAuthMethod(source.authMethod)
    const next = await setSettingsPatch({
      providerAuthSettings: {
        [providerId]: { authMethod },
      },
    })
    broadcastSettingsUpdate({
      changedKeys: ['providerAuthSettings'],
      settings: next,
    })
    return next.providerAuthSettings[providerId]
  })

  handleVersioned(ipcMain, 'provider-runtime-settings:set', async (event, payload = {}) => {
    const source = payload && typeof payload === 'object' ? payload : {}
    const providerId = String(source.providerId || '').trim().toLowerCase()
    const ownSettings = ['anthropic', 'moonshot', 'openai'].includes(providerId)
    if (!ownSettings && (!isAutoCompactProvider(providerId) || providerId === 'compaction')) {
      throw new Error('Unsupported provider runtime settings target.')
    }
    if (!source.runtimeSettings || typeof source.runtimeSettings !== 'object' || Array.isArray(source.runtimeSettings)) {
      throw new Error('Provider runtime settings must be an object.')
    }
    // The app saves only the "compact at" value, the effort where the route offers one, and
    // Anthropic's thinking switch; every other provider runtime value lives in advanced.toml.
    const allowedKeys = [
      'autoCompactTokenLimit',
      ...(ownSettings || isCatalogEffortProvider(providerId) ? ['reasoningEffort'] : []),
      ...(providerId === 'anthropic' ? ['thinkingType'] : []),
    ]
    if (Object.keys(source.runtimeSettings).some((key) => !allowedKeys.includes(key))) {
      throw new Error('Unsupported provider runtime setting.')
    }
    const next = await setSettingsPatch({
      providerRuntimeSettings: {
        [providerId]: source.runtimeSettings,
      },
    })
    broadcastSettingsUpdate({
      changedKeys: ['providerRuntimeSettings'],
      settings: next,
    })
    return next.providerRuntimeSettings[providerId] || { autoCompactTokenLimit: 0 }
  })

  handleVersioned(ipcMain, 'moa-agent-limits:set', async (event, payload = {}) => {
    const source = payload && typeof payload === 'object' ? payload : {}
    // Settings saves only whether agents may change files; advanced.toml [agents.delegation] owns the limits.
    if (typeof source.agentWriteAccessEnabled !== 'boolean') throw new Error('agentWriteAccessEnabled must be true or false.')
    const next = await setSettingsPatch({ moaPolicy: { agentWriteAccessEnabled: source.agentWriteAccessEnabled } })
    broadcastSettingsUpdate({
      changedKeys: ['moaPolicy'],
      settings: next,
    })
    return { agentWriteAccessEnabled: next.moaPolicy?.agentWriteAccessEnabled === true }
  })

  handleVersioned(ipcMain, 'moa-roles:set', async (event, payload = {}) => {
    const source = payload && typeof payload === 'object' ? payload : {}
    const moaRoles = normalizeMoaRoles(source.moaRoles)
    const next = await setSettingsPatch({ moaRoles })
    broadcastSettingsUpdate({
      changedKeys: ['moaRoles'],
      settings: next,
    })
    return { ok: true, moaRoles: next.moaRoles }
  })

}
