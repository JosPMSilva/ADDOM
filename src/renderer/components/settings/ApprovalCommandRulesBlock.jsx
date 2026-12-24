import React, { useCallback, useEffect, useState } from 'react'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { SETTINGS_BUTTON } from './settings-controls.mjs'
import {
  normalizeApprovalCommandRules,
  normalizeApprovalRuleProjectKey,
} from '../../../common/chat/approval-command-rules.mjs'

function projectName(projectKey = '') {
  const parts = String(projectKey || '').split('/').filter(Boolean)
  return parts[parts.length - 1] || projectKey
}

/**
 * Lists the commands the user chose to "Always allow" per project, with a way to remove each.
 * Rules are added only from an approval; this block can only remove them.
 */
export default function ApprovalCommandRulesBlock({ projectFolder = '' }) {
  const t = useSettingsTranslator()
  const [rules, setRules] = useState({})
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const settings = await window?.addom?.settings?.get?.()
      setRules(normalizeApprovalCommandRules(settings?.approvalCommandRules))
      setError('')
    } catch (loadError) {
      setError(String(loadError?.message || loadError || ''))
    }
  }, [])

  useEffect(() => {
    void load()
    const unsubscribe = window?.addom?.settings?.onUpdated?.(() => { void load() })
    return () => { try { unsubscribe?.() } catch { /* best-effort cleanup */ } }
  }, [load])

  const remove = useCallback(async (projectKey, command) => {
    const next = { ...rules, [projectKey]: (rules[projectKey] || []).filter((entry) => entry.command !== command) }
    if (next[projectKey].length === 0) delete next[projectKey]
    try {
      await window.addom.settings.set({ approvalCommandRules: next })
      await load()
    } catch (removeError) {
      setError(String(removeError?.message || removeError || ''))
    }
  }, [rules, load])

  const currentKey = normalizeApprovalRuleProjectKey(projectFolder)
  const projectKeys = Object.keys(rules).sort((left, right) => (
    (left === currentKey ? -1 : 0) - (right === currentKey ? -1 : 0) || left.localeCompare(right)
  ))

  return (
    <div data-ui="approval-command-rules">
      <p className="border-t border-divider py-3 text-[12px] leading-[1.125rem] text-text-secondary">
        {t('settings:sections.toolsSafety.alwaysAllowed.description', {
          defaultValue: 'Commands you chose to "Always allow" from an approval. They run in their project without asking. Remove one to be asked again.',
        })}
      </p>
      {projectKeys.length === 0 ? (
        <p className="border-t border-divider py-3 text-[13px] text-text-muted" data-ui="approval-command-rules-empty">
          {t('settings:sections.toolsSafety.alwaysAllowed.empty', { defaultValue: 'No commands are always allowed.' })}
        </p>
      ) : projectKeys.map((projectKey) => (
        <section key={projectKey} aria-label={projectName(projectKey)}>
          {(rules[projectKey] || []).map((entry) => (
            <div key={entry.command} className="flex min-h-[3.25rem] items-center justify-between gap-6 border-t border-divider py-3">
              <div className="min-w-0">
                <code className="break-all font-mono text-[12px] text-text-primary">{entry.command}</code>
                <p className="mt-0.5 text-[12px] text-text-muted" title={projectKey}>
                  {projectName(projectKey)}
                  {projectKey === currentKey
                    ? ` · ${t('settings:sections.toolsSafety.alwaysAllowed.currentProject', { defaultValue: 'Current project' })}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { void remove(projectKey, entry.command) }}
                aria-label={t('settings:sections.toolsSafety.alwaysAllowed.removeAria', {
                  defaultValue: 'Stop always allowing {{command}}',
                  command: entry.command,
                })}
                className={SETTINGS_BUTTON}
              >
                {t('settings:sections.toolsSafety.alwaysAllowed.remove', { defaultValue: 'Remove' })}
              </button>
            </div>
          ))}
        </section>
      ))}
      {error ? <p className="pb-3 text-[12px] text-danger-soft" role="alert">{error}</p> : null}
    </div>
  )
}
