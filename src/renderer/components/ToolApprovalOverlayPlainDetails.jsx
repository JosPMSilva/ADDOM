import React from 'react'
import { useRendererTranslation } from '../i18n/use-renderer-translation.mjs'
import { getApprovalReasonKinds, getApprovalTouches } from './approval-plain-details.mjs'

const TOUCH_DEFAULTS = Object.freeze({
  folder: 'Folder: {{value}}',
  outside: 'Outside the project: {{value}}',
  network: 'Network: {{value}}',
  packages: 'Packages: {{value}}',
})

const REASON_DEFAULTS = Object.freeze({
  outsideDelete: 'It deletes something outside the project.',
  unresolvedDelete: 'It deletes or moves something ADDOM can only locate when the command runs.',
  outsideChange: 'It changes files outside the project.',
  outsidePath: 'It uses paths outside the project.',
  outsideFolder: 'It runs in a folder outside the project.',
  dataFolder: 'It reaches ADDOM’s protected data folder. Saved-key vault access is blocked.',
  unknownCommand: 'This command isn’t on ADDOM’s list of known safe commands.',
  network: 'It may connect to the internet.',
  privateNetwork: 'It connects to a local or private network address.',
  systemInstall: 'It installs software for the whole system.',
  projectInstall: 'It installs packages for this project.',
  packageDownload: 'It may download and run a package.',
  privileged: 'It needs administrator rights or changes the system.',
  gitMetadata: 'It changes Git history or settings.',
  projectWipe: 'It can wipe the project or rewrite Git history.',
  publish: 'It publishes something outside this computer.',
  processStop: 'It stops a running process.',
  hostConfiguration: 'It changes system configuration, such as environment variables, the registry, services or scheduled tasks.',
  longRunning: 'It keeps running in the background.',
  generic: 'Your current permission mode asks before this kind of action.',
})

function asText(value) {
  return String(value ?? '').trim()
}

function formatApprovalInputValue(value) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value == null) return ''
  const flatList = Array.isArray(value) && value.every((item) => item == null || typeof item !== 'object')
  try {
    return flatList ? JSON.stringify(value) : JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function LineList({ items }) {
  if (items.length === 1) return <p className="break-words">{items[0]}</p>
  return (
    <ul className="space-y-0.5">
      {items.map((item, index) => <li key={`${index}:${item}`} className="break-words">{item}</li>)}
    </ul>
  )
}

function getVisibilityText(terminalSessionPolicyView, t) {
  const policy = terminalSessionPolicyView?.policy
  if (!policy) return ''
  if (asText(policy.action).toLowerCase() === 'open') {
    return t('core:toolApprovalOverlay.policy.terminalVisibleOpen', { defaultValue: 'If approved, ADDOM opens a terminal you can see in this chat. The assistant keeps using that same terminal.' })
  }
  const sessionId = asText(policy.sessionId)
  return sessionId
    ? t('core:toolApprovalOverlay.policy.terminalVisibleReuse', { defaultValue: 'Uses the terminal already open in this chat ({{sessionId}}).', sessionId })
    : ''
}

// Everything the card does not already say, in one list: what the action reaches, why ADDOM
// asks, what you will see, and the request exactly as the assistant sent it. The card's own
// warning line already carries the policy warning, and a request value the card already
// prints as is (the command, the URL, the folder, the new file content in a diff) is not
// listed again.
export default function ApprovalPlainDetails({
  pending,
  toolInput,
  runCommandPolicyView,
  browserActionPolicyView,
  terminalSessionPolicyView,
  shownCwd = '',
  shownValue = '',
  shownContent = '',
}) {
  const { t } = useRendererTranslation(['core'])
  const touches = getApprovalTouches({ pending, toolInput, runCommandPolicyView, browserActionPolicyView, terminalSessionPolicyView })
    .filter((touch) => !(touch.kind === 'folder' && touch.value === asText(shownCwd)))
    .map((touch) => t(`core:toolApprovalOverlay.plainDetails.touch.${touch.kind}`, { defaultValue: TOUCH_DEFAULTS[touch.kind], value: touch.value }))
  const reasonKinds = getApprovalReasonKinds(pending)
  const reasons = (reasonKinds.length > 0 ? reasonKinds : ['generic'])
    .map((kind) => t(`core:toolApprovalOverlay.plainDetails.reason.${kind}`, { defaultValue: REASON_DEFAULTS[kind] }))
  const visibility = getVisibilityText(terminalSessionPolicyView, t)
  const shown = new Set([asText(shownCwd), asText(shownValue), asText(shownContent)].filter(Boolean))
  const requestEntries = Object.entries(toolInput || {})
    .map(([key, value]) => [key, formatApprovalInputValue(value)])
    .filter(([, text]) => !shown.has(asText(text)))

  // Each line reads as a sentence on its own, so Details carries no labels. The request
  // fields are what to check before allowing, so they sit on the same tint as the command.
  return (
    <div className="space-y-1.5 text-xs leading-5 text-text-secondary" data-ui="tool-approval-plain-details">
      <div data-ui="tool-approval-reasons">
        <LineList items={reasons} />
      </div>
      {touches.length > 0 && (
        <div data-ui="tool-approval-touches">
          <LineList items={touches} />
        </div>
      )}
      {visibility && <p data-ui="tool-approval-visibility">{visibility}</p>}
      {requestEntries.length > 0 && (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded bg-surface px-2.5 py-1.5" data-ui="tool-approval-exact-request">
          {requestEntries.map(([key, text]) => (
            <React.Fragment key={key}>
              <span className="font-mono text-text-tertiary">{key}</span>
              <pre className="m-0 max-h-36 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] font-mono text-xs leading-5 text-text-primary">
                <code>{text}</code>
              </pre>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  )
}
