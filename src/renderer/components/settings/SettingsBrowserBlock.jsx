import React from 'react'
import SettingsSection from './SettingsSection.jsx'
import FieldRow from '../ui/FieldRow.jsx'
import Icon from '../ui/Icon.jsx'
import { useSettingsTranslator } from './settings-panel-ui-utils.mjs'
import { SETTINGS_BUTTON, SETTINGS_INPUT, SETTINGS_SELECT } from './settings-controls.mjs'
import {
  BROWSER_BLOCKED_SITES_MAX,
  BROWSER_KEEP_COOKIES_OPTIONS,
  BROWSER_SEARCH_ENGINE_OPTIONS,
  DEFAULT_BROWSER_SETTINGS,
  normalizeBlockedSite,
  normalizeBrowserSettings,
} from '../../../common/browser/browser-settings.mjs'
import { confirmDeleteBrowsingData } from '../chat/browser-data.mjs'

const ENGINE_NAMES = Object.freeze({ google: 'Google', duckduckgo: 'DuckDuckGo', bing: 'Bing' })

function Select({ id, value, options, onChange }) {
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={SETTINGS_SELECT}>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  )
}

export default function SettingsBrowserBlock({
  browserSettings = DEFAULT_BROWSER_SETTINGS,
  onChange = () => {},
}) {
  const t = useSettingsTranslator(['settings', 'core'])
  const settings = normalizeBrowserSettings(browserSettings)
  const [draft, setDraft] = React.useState('')
  const [draftError, setDraftError] = React.useState('')
  const [deleted, setDeleted] = React.useState(false)

  const addSite = () => {
    const site = normalizeBlockedSite(draft)
    if (!site) {
      setDraftError(t('settings:blocks.browser.blockedSitesInvalid', { defaultValue: 'Enter a site address, like example.com.' }))
      return
    }
    setDraft('')
    setDraftError('')
    if (!settings.blockedSites.includes(site)) onChange({ blockedSites: [...settings.blockedSites, site] })
  }
  const removeSite = (site) => onChange({ blockedSites: settings.blockedSites.filter((entry) => entry !== site) })
  const full = settings.blockedSites.length >= BROWSER_BLOCKED_SITES_MAX

  return (
    <SettingsSection
      title={<><Icon name="globe" className="text-accent" size={18} /> {t('settings:blocks.browser.title', { defaultValue: 'Browser' })}</>}
      description={t('settings:blocks.browser.description', {
        defaultValue: 'The browser you and the agent share in the side panel.',
      })}
    >
      <div className="contents" data-ui="settings-browser-preferences">
        <FieldRow
          htmlFor="settings-browser-search-engine"
          label={t('settings:blocks.browser.searchEngineLabel', { defaultValue: 'Search engine' })}
          description={t('settings:blocks.browser.searchEngineDescription', {
            defaultValue: 'Words typed in the address bar that aren’t an address are searched here.',
          })}
        >
          <Select
            id="settings-browser-search-engine"
            value={settings.searchEngine}
            options={BROWSER_SEARCH_ENGINE_OPTIONS.map((value) => ({ value, label: ENGINE_NAMES[value] || value }))}
            onChange={(value) => onChange({ searchEngine: value })}
          />
        </FieldRow>
        <FieldRow
          htmlFor="settings-browser-keep-cookies"
          label={t('settings:blocks.browser.keepCookiesLabel', { defaultValue: 'Keep cookies and site data' })}
          description={t('settings:blocks.browser.keepCookiesDescription', {
            defaultValue: 'Kept for each chat, so you stay signed in and pages keep what they saved, or deleted when the chat’s browser closes. Applies the next time a chat’s browser starts.',
          })}
        >
          <Select
            id="settings-browser-keep-cookies"
            value={settings.keepCookies}
            options={BROWSER_KEEP_COOKIES_OPTIONS.map((value) => ({
              value,
              label: value === 'always'
                ? t('settings:blocks.browser.keepCookiesAlways', { defaultValue: 'Always' })
                : t('settings:blocks.browser.keepCookiesSession', { defaultValue: 'While the browser is open' }),
            }))}
            onChange={(value) => onChange({ keepCookies: value })}
          />
        </FieldRow>
        <FieldRow
          htmlFor="settings-browser-blocked-site"
          label={t('settings:blocks.browser.blockedSitesLabel', { defaultValue: 'Blocked sites' })}
          description={t('settings:blocks.browser.blockedSitesDescription', {
            defaultValue: 'Neither you nor the agent can open these sites or their subdomains.',
          })}
        >
          <form
            className="flex items-center gap-1.5"
            onSubmit={(event) => { event.preventDefault(); addSite() }}
          >
            <input
              id="settings-browser-blocked-site"
              type="text"
              value={draft}
              disabled={full}
              spellCheck={false}
              autoComplete="off"
              placeholder="example.com"
              aria-invalid={draftError ? 'true' : undefined}
              aria-describedby={draftError ? 'settings-browser-blocked-site-error' : undefined}
              onChange={(event) => { setDraft(event.target.value); setDraftError('') }}
              className={`${SETTINGS_INPUT} w-44`}
            />
            <button type="submit" className={SETTINGS_BUTTON} disabled={full || !draft.trim()}>
              {t('settings:blocks.browser.blockedSitesAdd', { defaultValue: 'Block' })}
            </button>
          </form>
        </FieldRow>
        {draftError ? (
          <p id="settings-browser-blocked-site-error" role="alert" className="-mt-1 text-right text-[12px] text-danger">{draftError}</p>
        ) : null}
        {settings.blockedSites.length > 0 ? (
          <ul className="flex flex-col gap-0.5" aria-label={t('settings:blocks.browser.blockedSitesLabel', { defaultValue: 'Blocked sites' })}>
            {settings.blockedSites.map((site) => (
              <li key={site} className="flex h-7 items-center justify-between gap-2 rounded-md pl-2 text-[13px] text-text-secondary hover:bg-surface-panel">
                <span className="min-w-0 truncate">{site}</span>
                <button
                  type="button"
                  onClick={() => removeSite(site)}
                  aria-label={t('settings:blocks.browser.blockedSitesRemove', { site, defaultValue: 'Unblock {{site}}' })}
                  className="flex size-7 shrink-0 items-center justify-center rounded-md text-text-tertiary hover:bg-surface-panel-alt hover:text-text-primary"
                >
                  <Icon name="x" size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <FieldRow
          label={t('settings:blocks.browser.deleteDataLabel', { defaultValue: 'Browsing data' })}
          description={deleted
            ? t('settings:blocks.browser.deleteDataDone', { defaultValue: 'Deleted. Sites will ask you to sign in again.' })
            : t('settings:blocks.browser.deleteDataDescription', {
              defaultValue: 'Cookies, site data, cached files and page history, in every chat.',
            })}
        >
          <button
            type="button"
            className={SETTINGS_BUTTON.replace('text-text-secondary', 'text-danger').replace('enabled:hover:text-text-primary', 'enabled:hover:text-danger')}
            onClick={async () => setDeleted(await confirmDeleteBrowsingData(t))}
          >
            {t('settings:blocks.browser.deleteData', { defaultValue: 'Delete…' })}
          </button>
        </FieldRow>
      </div>
    </SettingsSection>
  )
}
