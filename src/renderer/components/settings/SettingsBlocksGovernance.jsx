// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import React from 'react'
import SettingsSection from './SettingsSection.jsx'
import Icon from '../ui/Icon.jsx'
import SettingsUpdateSection, { UpdateStatusText } from './SettingsUpdateSection.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import { getLocalizedInstructionsGuideBlock } from '../../content/instructions-catalog-i18n.mjs'
import { useRendererFormattingLocale } from '../../i18n/use-formatting-locale.mjs'
import { SETTINGS_BUTTON } from './settings-controls.mjs'
import MoaAgentsSection from './MoaAgentsSection.jsx'
import AgentPolicySettings from './AgentPolicySettings.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { FEEDBACK_URL, reportProblemUrl } from './feedback-links.mjs'

// Settings → Agents: how agents work (switches, sliders, Advanced limits).
export function AgentPolicyBlock({ agentSettings, setAgentSettings, providers }) {
  return (
    <div data-ui="settings-agent-policy">
      <AgentPolicySettings agentSettings={agentSettings} setAgentSettings={setAgentSettings} providers={providers} />
    </div>
  )
}

// Settings → Agent roles: the roster, set apart from the controls above it.
export function AgentRolesBlock(props) {
  return (
    <div data-ui="settings-subagents">
      <MoaAgentsSection {...props} />
    </div>
  )
}

// Settings → General → About: the version with its update state, the guide, feedback, and the legal documents.
export function AboutBlock({
  version,
  updateStatus = null,
  updateInfo = null,
  updatePct = 0,
  onCheckUpdate,
  onDownloadUpdate,
  onInstallUpdate,
  onOpenInstructions,
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const guideCopy = getLocalizedInstructionsGuideBlock(useRendererFormattingLocale())
  const [legalError, setLegalError] = React.useState('')
  const openLegalDocumentError = t('settings:blocks.about.openLegalDocumentError', {
    defaultValue: 'Unable to open legal document.',
  })

  const handleOpenLegalDocument = React.useCallback(async (documentId) => {
    setLegalError('')
    try {
      const result = await window.addom?.app?.openLegalDocument?.(documentId)
      if (!result?.ok) {
        setLegalError(String(result?.error || openLegalDocumentError))
      }
    } catch (error) {
      setLegalError(String(error?.message || error || openLegalDocumentError))
    }
  }, [openLegalDocumentError])
  const legalButton = (documentId, label) => (
    <button type="button" onClick={() => { handleOpenLegalDocument(documentId) }} className={SETTINGS_BUTTON}>
      {label}
    </button>
  )

  return (
    <SettingsSection title={<><Icon name="info" className="text-accent" size={18} /> {t('settings:blocks.about.title', { defaultValue: 'About' })}</>} description="">
      <div data-ui="settings-about" className="contents">
        <FieldRow
          label={`ADDOM v${version || 'unknown'}`}
          description={t('settings:blocks.about.tagline', { defaultValue: 'Local-first AI coding workspace · Your keys or accounts · No developer telemetry' })}
          status={<UpdateStatusText status={updateStatus} info={updateInfo} pct={updatePct} t={t} />}
        >
          <SettingsUpdateSection
            status={updateStatus}
            info={updateInfo}
            pct={updatePct}
            onCheck={onCheckUpdate}
            onDownload={onDownloadUpdate}
            onInstall={onInstallUpdate}
          />
        </FieldRow>
        {onOpenInstructions ? (
          <FieldRow label={guideCopy?.sectionTitle} description={guideCopy?.sectionDescription}>
            <button type="button" onClick={onOpenInstructions} className={SETTINGS_BUTTON} data-ui="settings-usage-guide">
              {guideCopy?.openGuide}
            </button>
          </FieldRow>
        ) : null}
        <FieldRow
          label={t('settings:blocks.about.feedback', { defaultValue: 'Feedback' })}
          description={t('settings:blocks.about.feedbackDescription', { defaultValue: 'Share an idea, or report a bug or an inappropriate AI reply. Both open GitHub, where posts are public, so leave out private details.' })}
        >
          <button type="button" onClick={() => { void window.addom?.shell?.openExternal?.(FEEDBACK_URL) }} className={SETTINGS_BUTTON} data-ui="settings-share-feedback">
            {t('settings:blocks.about.shareFeedback', { defaultValue: 'Share feedback or ideas' })}
          </button>
          <button type="button" onClick={() => { void window.addom?.shell?.openExternal?.(reportProblemUrl({ version, windowsVersion: window.addom?._system?.version, storeApp: window.addom?._system?.storeApp })) }} className={SETTINGS_BUTTON} data-ui="settings-report-problem">
            {t('settings:blocks.about.reportProblem', { defaultValue: 'Report a problem' })}
          </button>
        </FieldRow>
        <FieldRow
          label={t('settings:blocks.about.license', { defaultValue: 'License' })}
          description={`${t('settings:blocks.about.copyright', { defaultValue: 'Copyright (c) 2026 JosPMSilva.' })} ${t('settings:blocks.about.licenseLineOne', { defaultValue: 'Licensed under the Mozilla Public License 2.0 (MPL-2.0).' })}`}
        >
          {legalButton('project-license', t('settings:blocks.about.projectLicense', { defaultValue: 'Project license' }))}
          {legalButton('project-source', t('settings:blocks.about.correspondingSource', { defaultValue: 'Corresponding source' }))}
        </FieldRow>
        <FieldRow
          label={t('settings:blocks.about.thirdParty', { defaultValue: 'Third-party software' })}
          description={legalError
            ? t('settings:blocks.about.legalDocumentsUnavailable', { defaultValue: 'Legal documents unavailable: {{error}}', error: legalError })
            : t('settings:blocks.about.thirdPartyDescription', { defaultValue: 'Notices and the full inventory of open source components.' })}
        >
          {legalButton('third-party-notices', t('settings:blocks.about.openSourceNotices', { defaultValue: 'Open source notices' }))}
          {legalButton('oss-inventory', t('settings:blocks.about.thirdPartyInventory', { defaultValue: 'Third-party inventory' }))}
        </FieldRow>
      </div>
    </SettingsSection>
  )
}
