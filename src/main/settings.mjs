import fs from 'fs'
import path from 'path'
import crypto from 'node:crypto'
import { normalizeAutomationDailyLimit } from '../common/automations/automation-record.mjs'
import { DEFAULT_UI_ZOOM_FACTOR, normalizeUiZoomFactor } from '../common/ui/application-zoom.mjs'
import { DEFAULT_MOA_POLICY, normalizeMoaPolicy } from './moa/moa-policy.mjs'
import { DEFAULT_AGENT_SETTINGS, normalizeAgentSettings } from '../common/agents/agent-settings.mjs'
import { enforceMoaProductionGuardrails } from '../common/moa/moa-guardrails.mjs'
import {
  COMPLIANCE_MODE_WARN_ONLY,
  normalizeComplianceMode,
  normalizeProviderTermsAcknowledgements,
} from '../common/compliance/compliance-settings.mjs'
import {
  DEFAULT_ATTACHMENT_TEXT_EXTRACTION_SETTINGS,
  normalizeAttachmentTextExtractionSettings,
} from '../common/attachments/attachment-support-policy.mjs'
import {
  DEFAULT_MODEL_CATALOG_VISIBILITY,
  normalizeModelCatalogVisibility,
  normalizeOpenRouterModelCatalogVisibility,
} from '../common/api-clients/model-catalog-visibility.mjs'
import {
  DEFAULT_PERMISSION_MODE,
  normalizePermissionMode,
} from '../common/chat/permission-mode.mjs'
import {
  DEFAULT_RISKY_ACTION_POLICY,
  normalizeRiskyActionPolicy,
} from '../common/chat/risky-action-policy.mjs'
import { normalizeApprovalCommandRules } from '../common/chat/approval-command-rules.mjs'
import { DEFAULT_COMMAND_SAFETY, normalizeCommandSafety } from './settings-command-safety.mjs'
import { applyRuntimePolicySettingsPatch } from './settings-runtime-policy-patch.mjs'
import {
  normalizeCustomPipelines,
  normalizeMoaRoles,
} from './settings-moa-roles.mjs'
import { normalizeProviderAuthSettings } from './settings-provider-auth.mjs'
import { getUserDataPath } from './platform/electron-app.mjs'
import {
  DEFAULT_PROVIDER_RUNTIME_SETTINGS,
  normalizeProviderRuntimeSettings,
} from '../common/api-clients/openai-runtime-types.mjs'
import {
  DEFAULT_CHAT_TYPOGRAPHY_SETTINGS,
  normalizeChatTypographySettings,
} from '../common/chat/chat-typography-settings.mjs'
import {
  DEFAULT_UI_SCALING_SETTINGS,
  normalizeUiScalingSettings,
} from '../common/ui/ui-scaling-settings.mjs'
import {
  DEFAULT_BACKGROUND_TONE_SETTINGS,
  normalizeBackgroundToneSettings,
} from '../common/ui/background-tone-settings.mjs'
import { SYSTEM_UI_LOCALE, normalizeUiLocale } from '../common/i18n/locale-config.mjs'
import { DEFAULT_APPEARANCE_SETTINGS, normalizeAppearanceSettings } from '../common/ui/appearance-settings.mjs'
import {
  DEFAULT_TERMINAL_SETTINGS,
  normalizeTerminalSettings,
} from '../common/terminal/terminal-settings.mjs'
import { DEFAULT_BROWSER_SETTINGS, normalizeBrowserSettings } from '../common/browser/browser-settings.mjs'
import { applyUiSurfaceSettingsPatch } from './settings-ui-surface-patch.mjs'
import { getAdvancedConfig } from './advanced-config.mjs'
import {
  mergeAdvancedOverlaySettings,
  withoutAdvancedOnlySettings,
} from './settings-effective-overlay.mjs'
import { updateBrowserUserSettings } from './tools/browser-user-settings.mjs'
import { resolveMoaAdvancedOverlayState } from './moa/moa-production-diagnostics.mjs'

export { DEFAULT_COMMAND_SAFETY, normalizeCommandSafety } from './settings-command-safety.mjs'

const SECURITY_FIELDS = ['permissionMode', 'riskyActionPolicy', 'commandSafety', 'agentSettings']
const EDITOR_LANGUAGE_SERVICE_ROLLOUT_CHANNELS = new Set(['off', 'shadow', 'pilot'])

export const DEFAULT_EDITOR_LANGUAGE_SERVICE_PLATFORM = Object.freeze({
  enabled: true,
  rolloutChannel: 'pilot',
})

let settingsCache = null
let settingsCacheMtimeMs = null
let settingsCacheSize = -1
let settingsCachePath = ''
let settingsWriteQueue = Promise.resolve()
let lastSecuritySnapshot = null
let lastSecurityHash = ''
let pendingSettingsSecurityWarning = null
let lastSettingsSecurityWarningFingerprint = ''
let settingsSecurityWarningSequence = 0

export function getSettingsFilePath() {
  return path.join(getUserDataPath(), 'settings.json')
}

function getSettingsSecurityAuditFilePath() {
  return path.join(getUserDataPath(), 'settings-security-audit.json')
}

export const DEFAULT_SETTINGS = Object.freeze({
  uiLocale: SYSTEM_UI_LOCALE,
  permissionMode: DEFAULT_PERMISSION_MODE,
  riskyActionPolicy: DEFAULT_RISKY_ACTION_POLICY,
  providerAuthSettings: {
    openai: {
      authMethod: 'chatgpt_plan',
    },
  },
  inlineCompletionEnabled: true,
  turnEndNotificationsEnabled: true,
  automationDailyLimitHours: normalizeAutomationDailyLimit(),
  commandSafety: { ...DEFAULT_COMMAND_SAFETY },

  approvalCommandRules: {},
  liveExecutionStreamEnabled: true,
  taskListEnabled: true,
  moaRoles: [],
  customPipelines: [],
  customPipelinesEnabled: false,
  moaPolicy: { ...DEFAULT_MOA_POLICY },
  agentSettings: DEFAULT_AGENT_SETTINGS,
  complianceMode: COMPLIANCE_MODE_WARN_ONLY,
  providerTermsAcknowledgements: {},
  providerRuntimeSettings: { ...DEFAULT_PROVIDER_RUNTIME_SETTINGS },
  attachmentTextExtraction: { ...DEFAULT_ATTACHMENT_TEXT_EXTRACTION_SETTINGS },
  editorLanguageServicePlatform: { ...DEFAULT_EDITOR_LANGUAGE_SERVICE_PLATFORM },
  modelCatalogVisibility: cloneJsonSafe(DEFAULT_MODEL_CATALOG_VISIBILITY),
  uiScaling: { ...DEFAULT_UI_SCALING_SETTINGS },
  uiZoomFactor: DEFAULT_UI_ZOOM_FACTOR,
  backgroundTone: { ...DEFAULT_BACKGROUND_TONE_SETTINGS },
  appearance: { ...DEFAULT_APPEARANCE_SETTINGS },
  chatTypography: { ...DEFAULT_CHAT_TYPOGRAPHY_SETTINGS },
  terminal: { ...DEFAULT_TERMINAL_SETTINGS },
  browser: { ...DEFAULT_BROWSER_SETTINGS, blockedSites: [] },
})

function normalizeEditorLanguageServiceRolloutChannel(value, fallback = 'off') {
  const normalizedFallback = EDITOR_LANGUAGE_SERVICE_ROLLOUT_CHANNELS.has(String(fallback || '').trim().toLowerCase())
    ? String(fallback || '').trim().toLowerCase()
    : 'off'
  const normalized = String(value || '').trim().toLowerCase()
  return EDITOR_LANGUAGE_SERVICE_ROLLOUT_CHANNELS.has(normalized) ? normalized : normalizedFallback
}

export function normalizeEditorLanguageServicePlatform(raw = {}, fallback = DEFAULT_EDITOR_LANGUAGE_SERVICE_PLATFORM) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const base = fallback && typeof fallback === 'object'
    ? fallback
    : DEFAULT_EDITOR_LANGUAGE_SERVICE_PLATFORM
  const enabled = source.enabled == null
    ? base.enabled === true
    : source.enabled === true
  const baseChannel = normalizeEditorLanguageServiceRolloutChannel(base.rolloutChannel, 'off')
  const requestedChannel = normalizeEditorLanguageServiceRolloutChannel(
    source.rolloutChannel,
    enabled && baseChannel === 'off' ? 'shadow' : baseChannel,
  )
  return {
    enabled,
    rolloutChannel: enabled
      ? (requestedChannel === 'off' ? 'shadow' : requestedChannel)
      : 'off',
  }
}

function normalize(raw = {}, options = {}) {
  const customPipelinesEnabled = options?.customPipelinesEnabled === true
  const uiLocale = normalizeUiLocale(raw.uiLocale, SYSTEM_UI_LOCALE)
  const permissionMode = normalizePermissionMode(raw.permissionMode, DEFAULT_PERMISSION_MODE)
  const normalizedMoaRoles = normalizeMoaRoles(raw.moaRoles)
  const normalizedMoaPolicy = normalizeMoaPolicy(raw.moaPolicy, DEFAULT_MOA_POLICY)
  const agentSettings = normalizeAgentSettings(raw.agentSettings)
  const guardedMoa = enforceMoaProductionGuardrails({ moaRoles: normalizedMoaRoles, moaPolicy: normalizedMoaPolicy })
  const complianceMode = normalizeComplianceMode(raw.complianceMode, COMPLIANCE_MODE_WARN_ONLY)
  const providerTermsAcknowledgements = normalizeProviderTermsAcknowledgements(raw.providerTermsAcknowledgements)
  const commandSafety = normalizeCommandSafety(
    raw.commandSafety && typeof raw.commandSafety === 'object' ? raw.commandSafety : {},
    DEFAULT_COMMAND_SAFETY,
  )
  const providerRuntimeSettings = normalizeProviderRuntimeSettings(
    raw.providerRuntimeSettings,
    DEFAULT_PROVIDER_RUNTIME_SETTINGS,
  )
  const providerAuthSettings = normalizeProviderAuthSettings(
    raw.providerAuthSettings,
    DEFAULT_SETTINGS.providerAuthSettings,
  )
  const attachmentTextExtraction = normalizeAttachmentTextExtractionSettings(
    raw.attachmentTextExtraction,
    DEFAULT_ATTACHMENT_TEXT_EXTRACTION_SETTINGS,
  )
  const editorLanguageServicePlatform = normalizeEditorLanguageServicePlatform(
    raw.editorLanguageServicePlatform,
    DEFAULT_EDITOR_LANGUAGE_SERVICE_PLATFORM,
  )
  const modelCatalogVisibility = normalizeModelCatalogVisibility(raw.modelCatalogVisibility)
  const uiScaling = normalizeUiScalingSettings(
    raw.uiScaling,
    DEFAULT_UI_SCALING_SETTINGS,
  )
  const backgroundTone = normalizeBackgroundToneSettings(
    raw.backgroundTone,
    DEFAULT_BACKGROUND_TONE_SETTINGS,
  )
  const appearance = normalizeAppearanceSettings(raw.appearance, DEFAULT_APPEARANCE_SETTINGS)
  const chatTypography = normalizeChatTypographySettings(
    raw.chatTypography,
    DEFAULT_CHAT_TYPOGRAPHY_SETTINGS,
  )
  const terminal = normalizeTerminalSettings(raw.terminal, DEFAULT_TERMINAL_SETTINGS)
  const browser = normalizeBrowserSettings(raw.browser)
  return {
    uiLocale,
    permissionMode,
    riskyActionPolicy: normalizeRiskyActionPolicy(raw.riskyActionPolicy, DEFAULT_RISKY_ACTION_POLICY),
    inlineCompletionEnabled: raw.inlineCompletionEnabled !== false,
    turnEndNotificationsEnabled: raw.turnEndNotificationsEnabled !== false,
    automationDailyLimitHours: normalizeAutomationDailyLimit(raw.automationDailyLimitHours),
    commandSafety,

    approvalCommandRules: normalizeApprovalCommandRules(raw.approvalCommandRules),

    liveExecutionStreamEnabled: raw.liveExecutionStreamEnabled !== false,
    taskListEnabled: raw.taskListEnabled !== false,
    moaRoles: normalizeMoaRoles(guardedMoa.moaRoles),
    customPipelines: customPipelinesEnabled ? normalizeCustomPipelines(raw.customPipelines) : [],
    customPipelinesEnabled,
    // Budget per task replaces the separate per-agent and per-delegation token rows.
    moaPolicy: normalizeMoaPolicy(guardedMoa.moaPolicy, DEFAULT_MOA_POLICY),
    agentSettings,
    complianceMode,
    providerTermsAcknowledgements,
    providerAuthSettings,
    providerRuntimeSettings,
    attachmentTextExtraction,
    editorLanguageServicePlatform,
    modelCatalogVisibility,
    uiScaling,
    uiZoomFactor: normalizeUiZoomFactor(raw.uiZoomFactor),
    backgroundTone,
    appearance,
    chatTypography,
    terminal,
    browser,
  }
}

function cloneJsonSafe(value) {
  return JSON.parse(JSON.stringify(value))
}

function extractSecurityCriticalSettings(settings = {}) {
  return {
    permissionMode: normalizePermissionMode(settings.permissionMode, DEFAULT_PERMISSION_MODE),
    riskyActionPolicy: normalizeRiskyActionPolicy(settings.riskyActionPolicy, DEFAULT_RISKY_ACTION_POLICY),
    commandSafety: normalizeCommandSafety(settings.commandSafety, DEFAULT_COMMAND_SAFETY),
    agentSettings: normalizeAgentSettings(settings.agentSettings),
  }
}

function hashSecurityCriticalSettings(securityFields = {}) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(securityFields))
    .digest('hex')
}

function detectUnexpectedSecurityChanges(previousSettings = {}, nextSettings = {}) {
  const changed = []
  for (const field of SECURITY_FIELDS) {
    const prevValue = JSON.stringify(previousSettings?.[field] ?? null)
    const nextValue = JSON.stringify(nextSettings?.[field] ?? null)
    if (prevValue !== nextValue) changed.push(field)
  }
  return changed
}

function atomicWriteTextFile(targetPath, payload) {
  const safeTargetPath = String(targetPath || '').trim()
  if (!safeTargetPath) return
  const tempPath = `${safeTargetPath}.${crypto.randomBytes(8).toString('hex')}.tmp`
  fs.mkdirSync(path.dirname(safeTargetPath), { recursive: true })
  fs.writeFileSync(tempPath, String(payload ?? ''), 'utf8')
  try {
    fs.renameSync(tempPath, safeTargetPath)
  } catch {
    fs.writeFileSync(safeTargetPath, String(payload ?? ''), 'utf8')
    try { fs.unlinkSync(tempPath) } catch { /* best-effort temp file cleanup after fallback write */ }
  }
}

function readSettingsSecurityAudit() {
  const settingsSecurityAuditFilePath = getSettingsSecurityAuditFilePath()
  try {
    if (!fs.existsSync(settingsSecurityAuditFilePath)) return null
    const parsed = JSON.parse(fs.readFileSync(settingsSecurityAuditFilePath, 'utf8'))
    if (!parsed || typeof parsed !== 'object') return null
    const securityFields = parsed.securityFields && typeof parsed.securityFields === 'object'
      ? extractSecurityCriticalSettings(parsed.securityFields)
      : null
    if (!securityFields) return null
    return { securityHash: hashSecurityCriticalSettings(securityFields), securityFields }
  } catch {
    return null
  }
}

function writeSettingsSecurityAudit(securityFields, securityHash) {
  const settingsSecurityAuditFilePath = getSettingsSecurityAuditFilePath()
  const payload = JSON.stringify({
    schemaVersion: 1,
    updatedAt: Date.now(),
    securityHash,
    securityFields,
  }, null, 2)
  atomicWriteTextFile(settingsSecurityAuditFilePath, payload)
}

function queueSettingsSecurityWarning({
  reason = 'unexpected_security_change',
  changedFields = [],
  previousSecurity = null,
  currentSecurity = null,
  auditHash = '',
  currentHash = '',
} = {}) {
  const settingsFilePath = getSettingsFilePath()
  const settingsSecurityAuditFilePath = getSettingsSecurityAuditFilePath()
  const normalizedChangedFields = Array.from(new Set(
    (Array.isArray(changedFields) ? changedFields : [])
      .map((field) => String(field || '').trim())
      .filter(Boolean),
  ))
  const fingerprint = JSON.stringify({
    reason: String(reason || '').trim(),
    changedFields: normalizedChangedFields,
    auditHash: String(auditHash || '').trim().toLowerCase(),
    currentHash: String(currentHash || '').trim().toLowerCase(),
  })
  if (fingerprint === lastSettingsSecurityWarningFingerprint) return

  pendingSettingsSecurityWarning = {
    id: `settings_security_warning_${Date.now()}_${(++settingsSecurityWarningSequence).toString(36)}`,
    detectedAt: Date.now(),
    reason: String(reason || 'unexpected_security_change').trim() || 'unexpected_security_change',
    changedFields: normalizedChangedFields,
    settingsPath: settingsFilePath,
    auditPath: settingsSecurityAuditFilePath,
    auditHash: String(auditHash || '').trim().toLowerCase(),
    currentHash: String(currentHash || '').trim().toLowerCase(),
    previousSecurity: previousSecurity ? cloneJsonSafe(previousSecurity) : null,
    currentSecurity: currentSecurity ? cloneJsonSafe(currentSecurity) : null,
  }
  lastSettingsSecurityWarningFingerprint = fingerprint
}

function observeSettingsSecurity(settings) {
  const currentSecurity = extractSecurityCriticalSettings(settings)
  const currentHash = hashSecurityCriticalSettings(currentSecurity)
  const audit = readSettingsSecurityAudit()
  const auditHash = String(audit?.securityHash || '').trim().toLowerCase()
  const auditSecurity = audit?.securityFields && typeof audit.securityFields === 'object'
    ? audit.securityFields
    : null
  const baselineSecurity = lastSecuritySnapshot || auditSecurity
  const baselineHash = lastSecurityHash || auditHash
  const changedFields = baselineSecurity
    ? detectUnexpectedSecurityChanges(baselineSecurity, currentSecurity)
    : []
  const hashMismatch = !!auditHash && auditHash !== currentHash

  if ((baselineHash && baselineHash !== currentHash) || hashMismatch || changedFields.length > 0) {
    queueSettingsSecurityWarning({
      reason: hashMismatch ? 'settings_integrity_mismatch' : 'unexpected_security_change',
      changedFields,
      previousSecurity: baselineSecurity,
      currentSecurity,
      auditHash,
      currentHash,
    })
  }

  lastSecuritySnapshot = currentSecurity
  lastSecurityHash = currentHash

  if (!auditHash) {
    try {
      writeSettingsSecurityAudit(currentSecurity, currentHash)
    } catch (error) {
      console.warn('[settings] failed to initialize settings security audit:', error?.message || error)
    }
  }
}

function readSettingsFile() {
  const settingsFilePath = getSettingsFilePath()
  try {
    if (!fs.existsSync(settingsFilePath)) {
      settingsCache = {}
      settingsCacheMtimeMs = null
      settingsCachePath = settingsFilePath
      return {}
    }
    const stat = fs.statSync(settingsFilePath)
    const mtimeMs = Number(stat?.mtimeMs || 0) || 0
    const size = Number(stat?.size ?? -1)
    if (
      settingsCache
      && typeof settingsCache === 'object'
      && settingsCachePath === settingsFilePath
      && settingsCacheMtimeMs === mtimeMs
      && settingsCacheSize === size
    ) {
      return { ...settingsCache }
    }
    const parsed = JSON.parse(fs.readFileSync(settingsFilePath, 'utf8'))
    const safeParsed = parsed && typeof parsed === 'object' ? withoutAdvancedOnlySettings(parsed) : {}
    settingsCache = { ...safeParsed }
    settingsCacheMtimeMs = mtimeMs
    settingsCacheSize = size
    settingsCachePath = settingsFilePath
    return { ...safeParsed }
  } catch {
    settingsCache = {}
    settingsCacheMtimeMs = null
    settingsCachePath = settingsFilePath
    return {}
  }
}

function writeSettingsFile(settings) {
  const safeSettings = settings && typeof settings === 'object' ? withoutAdvancedOnlySettings(settings) : {}
  const payload = JSON.stringify(safeSettings, null, 2)
  const securityFields = extractSecurityCriticalSettings(safeSettings)
  const securityHash = hashSecurityCriticalSettings(securityFields)
  const settingsFilePath = getSettingsFilePath()

  atomicWriteTextFile(settingsFilePath, payload)
  try {
    writeSettingsSecurityAudit(securityFields, securityHash)
  } catch (error) {
    console.warn('[settings] failed to persist settings security audit:', error?.message || error)
  }

  settingsCache = { ...safeSettings }
  settingsCachePath = settingsFilePath
  try {
    const stat = fs.statSync(settingsFilePath)
    settingsCacheMtimeMs = Number(stat?.mtimeMs || 0) || 0
    settingsCacheSize = Number(stat?.size ?? -1)
  } catch {
    settingsCacheMtimeMs = null
  }
  lastSecuritySnapshot = securityFields
  lastSecurityHash = securityHash
  lastSettingsSecurityWarningFingerprint = ''
}

function areSettingsSnapshotsEqual(left = {}, right = {}) {
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right))
}

export { normalizeCustomPipelines, normalizeMoaRoles }

export function getPersistedSettings() {
  const rawSettings = readSettingsFile()
  const normalized = normalize(rawSettings)
  const next = { ...DEFAULT_SETTINGS, ...normalized }
  observeSettingsSecurity(next)
  return next
}

export function applyAdvancedOverlay(settings = {}, overlay = {}) {
  const base = settings && typeof settings === 'object' ? settings : {}
  const advancedOverlay = overlay && typeof overlay === 'object' ? overlay : {}
  if (Object.keys(advancedOverlay).length === 0) return normalize(base)
  const moaAdvanced = resolveMoaAdvancedOverlayState(advancedOverlay)
  return normalize(mergeAdvancedOverlaySettings(base, advancedOverlay), {
    customPipelinesEnabled: moaAdvanced.customPipelinesEnabled,
  })
}

export function getSettings() {
  const rawSettings = readSettingsFile()
  const persisted = getPersistedSettings()
  const advancedConfig = getAdvancedConfig()
  const overlay = advancedConfig?.overlay && typeof advancedConfig.overlay === 'object'
    ? advancedConfig.overlay
    : {}
  const moaAdvanced = resolveMoaAdvancedOverlayState(overlay)
  const effectiveBase = moaAdvanced.customPipelinesEnabled
    ? normalize(rawSettings, { customPipelinesEnabled: true })
    : persisted
  const effective = applyAdvancedOverlay(effectiveBase, overlay)
  updateBrowserUserSettings(effective.browser)
  return effective
}

const isPlainObject = value => !!value && typeof value === 'object' && !Array.isArray(value)

function mergeProviderMap(current, patch, defaults) {
  const base = isPlainObject(current) ? current : defaults
  const merged = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    merged[key] = isPlainObject(value) ? { ...(isPlainObject(base[key]) ? base[key] : defaults[key] || {}), ...value } : value
  }
  return merged
}

function applySettingsPatch(patch = {}) {
  const current = getPersistedSettings()
  const mergedPatch = { ...patch }
  applyRuntimePolicySettingsPatch(mergedPatch, patch, current)
  // Provider maps merge per provider: a patch for one field of one provider keeps that provider's
  // other fields and every other provider.
  for (const [field, defaults] of [['providerAuthSettings', DEFAULT_SETTINGS.providerAuthSettings],
    ['providerRuntimeSettings', DEFAULT_PROVIDER_RUNTIME_SETTINGS]]) {
    if (isPlainObject(patch?.[field])) mergedPatch[field] = mergeProviderMap(current[field], patch[field], defaults)
    // A malformed map (an array, a string) never replaces the saved one.
    else delete mergedPatch[field]
  }
  if (patch?.editorLanguageServicePlatform && typeof patch.editorLanguageServicePlatform === 'object') {
    mergedPatch.editorLanguageServicePlatform = {
      ...(current.editorLanguageServicePlatform && typeof current.editorLanguageServicePlatform === 'object'
        ? current.editorLanguageServicePlatform
        : DEFAULT_EDITOR_LANGUAGE_SERVICE_PLATFORM),
      ...patch.editorLanguageServicePlatform,
    }
  }
  if (patch?.modelCatalogVisibility && typeof patch.modelCatalogVisibility === 'object') {
    const currentVisibility = normalizeModelCatalogVisibility(current.modelCatalogVisibility)
    const rawVisibilityPatch = patch.modelCatalogVisibility
    mergedPatch.modelCatalogVisibility = {
      ...currentVisibility,
      ...(Object.prototype.hasOwnProperty.call(rawVisibilityPatch, 'openrouter')
        ? { openrouter: normalizeOpenRouterModelCatalogVisibility(rawVisibilityPatch.openrouter) }
        : {}),
    }
  }
  if (patch?.agentSettings && typeof patch.agentSettings === 'object') {
    mergedPatch.agentSettings = {
      ...(current.agentSettings && typeof current.agentSettings === 'object'
        ? current.agentSettings
        : DEFAULT_AGENT_SETTINGS),
      ...patch.agentSettings,
      limits: {
        ...(current.agentSettings?.limits || DEFAULT_AGENT_SETTINGS.limits),
        ...(patch.agentSettings?.limits && typeof patch.agentSettings.limits === 'object'
          ? patch.agentSettings.limits
          : {}),
      },
      providerConcurrencyCaps: Object.prototype.hasOwnProperty.call(
        patch.agentSettings,
        'providerConcurrencyCaps',
      )
        ? patch.agentSettings.providerConcurrencyCaps
        : current.agentSettings?.providerConcurrencyCaps,
    }
  }
  applyUiSurfaceSettingsPatch(mergedPatch, patch, current)
  const advancedConfig = getAdvancedConfig()
  const { customPipelinesEnabled } = resolveMoaAdvancedOverlayState(advancedConfig?.overlay)
  const next = normalize({ ...current, ...mergedPatch }, { customPipelinesEnabled })
  const forceCustomPipelineWrite = customPipelinesEnabled && Object.prototype.hasOwnProperty.call(mergedPatch, 'customPipelines')
  if (!forceCustomPipelineWrite && areSettingsSnapshotsEqual(current, next)) {
    return getSettings()
  }
  writeSettingsFile(next)
  return getSettings()
}

export function setSettingsPatch(patch = {}) {
  const safePatch = patch && typeof patch === 'object' ? patch : {}
  const run = () => applySettingsPatch(safePatch)
  const queued = settingsWriteQueue.then(run, run)
  settingsWriteQueue = queued.catch(() => {})
  return queued
}

/** Takes the security values now in settings.json as the expected ones, so they stop raising a warning. */
export function acceptCurrentSettingsSecurity() {
  const currentSecurity = extractSecurityCriticalSettings({ ...DEFAULT_SETTINGS, ...normalize(readSettingsFile()) })
  const currentHash = hashSecurityCriticalSettings(currentSecurity)
  writeSettingsSecurityAudit(currentSecurity, currentHash)
  lastSecuritySnapshot = currentSecurity
  lastSecurityHash = currentHash
  lastSettingsSecurityWarningFingerprint = ''
  pendingSettingsSecurityWarning = null
}

export function consumePendingSettingsSecurityWarning() {
  const warning = pendingSettingsSecurityWarning
  pendingSettingsSecurityWarning = null
  return warning ? cloneJsonSafe(warning) : null
}
