import { providerHasCredential } from '../../../common/api-clients/provider-credential-state.mjs'
import { resolveProviderProcessingMode } from '../../../common/api-clients/provider-processing-mode.mjs'
import useChatStore from '../../store/useChatStore.js'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'

/**
 * Fast processing for the chosen route, or null when the route has no fast mode. It is set
 * in the model menu; while it is on, the model trigger carries a lightning mark.
 */
export function useProcessingModeState({ provider = null, modelId = '', activeThreadId = '' } = {}) {
  const { t } = useRendererTranslation(['core'])
  const processingMode = useChatStore((state) => state.processingMode)
  const returnedProcessingMode = useChatStore((state) => state.returnedProcessingMode)
  const setProcessingMode = useChatStore((state) => state.setProcessingMode)
  const providerId = String(provider?.id || '').trim().toLowerCase()
  const authMethod = String(provider?.authMethod || 'api_key').trim().toLowerCase()
  const processing = resolveProviderProcessingMode({
    providerId,
    modelId,
    authMethod,
    providerConfigured: providerHasCredential(provider),
    requestedMode: processingMode,
  })

  if (!processing.availableModes.includes('fast')) return null

  const fast = processingMode === 'fast'
  const fastLabel = t('core:chat.controlRail.processingMode.fast', { defaultValue: 'Fast' })
  const standardLabel = t('core:chat.controlRail.processingMode.standard', { defaultValue: 'Standard' })
  // On the ChatGPT plan, Fast costs plan limits, not money (learn.chatgpt.com Speed, read 2026-11-11).
  const pricingNote = authMethod === 'chatgpt_plan'
    ? t('core:chat.controlRail.processingMode.planUsageNote', {
        defaultValue: 'Fast uses your ChatGPT plan limits at 2.5x the standard rate.',
      })
    : t('core:chat.controlRail.processingMode.pricingNote', {
        defaultValue: 'Faster processing may use premium pricing.',
      })
  const returnedNote = returnedProcessingMode
    ? t('core:chat.controlRail.processingMode.returnedMode', {
        defaultValue: 'Last response used {{mode}} processing.',
        mode: returnedProcessingMode === 'fast' ? fastLabel : standardLabel,
      })
    : ''
  // A switch keeps one name in both states and aria-checked says on or off (APG switch pattern), so
  // the name is the setting; only the tooltip names what a click does.
  const switchLabel = t('core:chat.controlRail.processingMode.enable', { defaultValue: 'Use faster processing' })
  const actionLabel = fast
    ? t('core:chat.controlRail.processingMode.disable', { defaultValue: 'Use standard processing' })
    : switchLabel
  // The notes are a description, so they are not read with the name as one run-on sentence.
  const description = [pricingNote, returnedNote].filter(Boolean).join(' ')
  return {
    fast,
    fastLabel,
    switchLabel,
    description,
    title: [actionLabel, description].filter(Boolean).join('\n'),
    toggle: () => setProcessingMode(fast ? 'standard' : 'fast', { threadId: activeThreadId }),
  }
}
