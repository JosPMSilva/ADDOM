import { ipcMain } from 'electron'
import * as vault from '../vault.mjs'
import { createInlineCompletion } from '../api-clients/ai-provider.mjs'
import {
  buildInlineCompletionMessages,
  isLocalProviderId,
  normalizeInlineCompletionPayload,
  resolveInlineCompletionRuntimeSettings,
  sanitizeInlineCompletionText,
} from './editor-completion-utils.mjs'
import { getSettings } from '../settings.mjs'
import { handleVersioned } from '../ipc/ipc-versioning.mjs'
import { resolveOpenAIExecutionAuth } from '../api-clients/openai-execution-auth.mjs'

const INLINE_COMPLETION_MAX_OUTPUT_TOKENS = 160

function missingApiKeyResponse(providerId = '') {
  return {
    ok: true,
    available: false,
    reason: 'missing_api_key',
    message: `No API key for ${providerId}. Add it in Settings.`,
  }
}

function blockedAuthResponse(message = '', reason = 'auth_blocked') {
  return {
    ok: true,
    available: false,
    reason: String(reason || 'auth_blocked').trim() || 'auth_blocked',
    message: String(message || 'OpenAI authentication is unavailable for inline completion.').trim(),
  }
}

async function requestInlineCompletion(payload = {}) {
  const normalized = normalizeInlineCompletionPayload(payload)
  if (!normalized.ok) {
    return {
      ok: false,
      error: normalized.error,
    }
  }

  const req = normalized.value
  const settings = getSettings()
  if (settings.inlineCompletionEnabled === false) {
    return {
      ok: true,
      available: false,
      reason: 'disabled',
    }
  }
  const providerId = String(req.providerId || '').trim().toLowerCase()
  const openAIAuth = providerId === 'openai'
    ? resolveOpenAIExecutionAuth()
    : null
  const apiKey = providerId === 'openai'
    ? String(openAIAuth?.apiKey || '')
    : String(vault.getKey(req.providerId) || '')
  if (providerId === 'openai' && openAIAuth?.ok !== true) {
    return blockedAuthResponse(
      openAIAuth?.userFacingBlockedMessage
      || openAIAuth?.blockedMessage
      || 'OpenAI authentication is unavailable for inline completion.',
      openAIAuth?.blockedReason || 'auth_blocked',
    )
  }
  if (!apiKey && !isLocalProviderId(req.providerId)) {
    return missingApiKeyResponse(req.providerId)
  }

  try {
    const messages = buildInlineCompletionMessages(req)
    const completionOptions = {
      model: req.model,
      messages,
      maxOutputTokens: INLINE_COMPLETION_MAX_OUTPUT_TOKENS,
      providerRuntimeSettings: resolveInlineCompletionRuntimeSettings(providerId, settings?.providerRuntimeSettings, req.model),
      requestContext: {
        projectId: '',
        threadId: '',
      },
    }
    const completionResult = await createInlineCompletion(req.providerId, apiKey, completionOptions)
    const completion = sanitizeInlineCompletionText(completionResult?.text || '', {
      prefix: req.prefix,
      suffix: req.suffix,
    })
    if (!completion) {
      return {
        ok: true,
        available: false,
        reason: 'empty_completion',
      }
    }
    return {
      ok: true,
      available: true,
      providerId: req.providerId,
      model: req.model,
      completion,
    }
  } catch (error) {
    return {
      ok: true,
      available: false,
      reason: 'provider_error',
      message: String(error?.message || error || 'Failed to generate completion.'),
    }
  }
}

export function registerEditorCompletionHandlers() {
  handleVersioned(ipcMain, 'editor:request-inline-completion', async (_event, payload = {}) => {
    return requestInlineCompletion(payload || {})
  })
}

