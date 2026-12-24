import React from 'react'
import SettingsSection from './SettingsSection.jsx'
import Icon from '../ui/Icon.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'

const RISKY_ACTION_RULES = Object.freeze([
  { id: 'ask', term: 'settings:blocks.executionMode.mode.ask', termDefault: '[[canon:ask]]', text: 'Asks before every risky action.' },
  { id: 'autonomy', term: 'settings:blocks.executionMode.mode.autonomy', termDefault: '[[canon:autonomy]]', text: 'Runs routine project work on its own. Asks the first time a risky network or install step comes up.' },
  { id: 'fullAccess', term: 'settings:blocks.executionMode.mode.fullAccess', termDefault: '[[canon:full_access]]', text: 'Runs destructive commands, global installs and elevated host steps without asking.' },
  { id: 'everyMode', term: 'settings:blocks.commandSafety.riskyActionApprovals.everyModeTerm', termDefault: 'Every mode', text: 'Deleting or moving anything outside the project asks every time ([[canon:full_access]] may use the system temporary folder). Protected locations and prohibited operations stay blocked.' },
  { id: 'git', term: 'settings:blocks.commandSafety.riskyActionApprovals.gitTerm', termDefault: 'Git metadata', text: 'Changes need approval in [[canon:ask]] and [[canon:autonomy]].' },
])

export function CommandSafetyBlock({
  projectFolder,
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const activeWorkspaceRoot = String(projectFolder || '').trim()

  return (
    <SettingsSection
      title={<><Icon name="shield-check" className="text-text-secondary" size={18} /> {t('settings:blocks.commandSafety.productionTitle', { defaultValue: 'Guardrails' })}</>}
      description={t('settings:blocks.commandSafety.productionDescription', {
        defaultValue: 'Hard guardrails stay on in all permission modes. Approvals only change when a turn pauses for risk-sensitive actions.',
      })}
    >
      <div className="contents" data-ui="settings-guardrails-diagnostics">
        <FieldRow
          layout="stack"
          label={t('settings:blocks.commandSafety.riskyActionApprovals.title', { defaultValue: 'Risky-action approvals' })}
        >
          {/* One line per mode, then what holds in every mode, so each rule is read on its own. */}
          <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-[12px] leading-[1.125rem]" data-ui="risky-action-rules">
            {RISKY_ACTION_RULES.map(({ id, term, termDefault, text }) => (
              <React.Fragment key={id}>
                <dt className="text-[13px] font-medium leading-[1.125rem] text-text-primary">{t(term, { defaultValue: termDefault })}</dt>
                <dd className="text-text-secondary">{t(`settings:blocks.commandSafety.riskyActionApprovals.rules.${id}`, { defaultValue: text })}</dd>
              </React.Fragment>
            ))}
          </dl>
          <p className="mt-3 text-[12px] leading-[1.125rem] text-text-muted">
            {activeWorkspaceRoot ? (
              <>
                {t('settings:blocks.commandSafety.riskyActionApprovals.activeProjectScope', { defaultValue: 'Active project session scope' })}{' '}
                <span data-ui="settings-active-project-scope" className="rounded-md bg-text-primary/[0.06] px-1.5 py-0.5 text-text-secondary [overflow-wrap:anywhere] [box-decoration-break:clone]">{activeWorkspaceRoot}</span>
              </>
            ) : t('settings:blocks.commandSafety.riskyActionApprovals.noActiveWorkspace', { defaultValue: 'No active workspace detected yet. Session-scoped risky-action memory starts once a project root is open.' })}
          </p>
        </FieldRow>
      </div>
    </SettingsSection>
  )
}
