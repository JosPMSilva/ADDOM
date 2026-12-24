import { DEFAULT_COMMAND_SAFETY } from './settings-command-safety.mjs'
import { DEFAULT_MOA_POLICY } from './moa/moa-policy.mjs'
import { DEFAULT_ATTACHMENT_TEXT_EXTRACTION_SETTINGS } from '../common/attachments/attachment-support-policy.mjs'

export function applyRuntimePolicySettingsPatch(mergedPatch, patch, current) {
  const policies = [
    ['commandSafety', DEFAULT_COMMAND_SAFETY],
    ['moaPolicy', DEFAULT_MOA_POLICY],
    ['attachmentTextExtraction', DEFAULT_ATTACHMENT_TEXT_EXTRACTION_SETTINGS],
  ]
  for (const [field, fallback] of policies) {
    if (patch?.[field] && typeof patch[field] === 'object') {
      mergedPatch[field] = {
        ...(current[field] && typeof current[field] === 'object' ? current[field] : fallback),
        ...patch[field],
      }
    }
  }
}
