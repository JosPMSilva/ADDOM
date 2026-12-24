import React from 'react'
import { localAgentProvider, localAgentConnectionError } from '../../../common/api-clients/local-agent-provider.mjs'
import { useRendererTranslation } from '../../i18n/use-renderer-translation.mjs'
import useVaultStore from '../../store/useVaultStore.js'
import { resolveAgentConversationRoutePresentation } from './agent-conversation-view-model.mjs'

import { agentStatusDotClass } from './agent-status-tone.mjs'
import { plainAgentPreview } from './plain-agent-preview.mjs'
import { agentCutOffLine } from './agent-cutoff-line.mjs'
import Icon from '../ui/Icon.jsx'
import { ProviderMark } from '../chat/ProviderMark.jsx'
import { getLogoUrl } from '../../utils/model-logos.js'

export const AGENT_NAVIGATOR_ROW_HEIGHT = 62

function DisclosureGlyph({ expanded }) {
  return (
    <Icon
      name="caret-right"
      size={12}
      className={[
        'text-text-tertiary transition-transform duration-100 motion-reduce:transition-none',
        expanded ? 'rotate-90' : '',
      ].join(' ')}
    />
  )
}

function AgentNavigatorRow({
  row,
  focused,
  statusLabel,
  durationLabel,
  hiddenLabel,
  hiddenAttentionLabel,
  disclosureLabel,
  partialVisibilityLabel,
  onSelect,
  onToggle,
  registerRef,
}) {
  const { t } = useRendererTranslation(['core'])
  const providers = useVaultStore((state) => state.providers)
  const route = resolveAgentConversationRoutePresentation({ node: row, providers, t })
  const localProvider = localAgentProvider(row.providerId)
  const connectionFailed = row.status === 'failed' && localProvider && (
    localAgentConnectionError(row.providerId,row.preview) || String(row.preview || '').includes('is not reachable at')
  )
  const plainPreview = React.useMemo(() => plainAgentPreview(row.preview), [row.preview])
  const preview = connectionFailed
    ? t('core:agentFailureNotice.localUnavailable', { defaultValue: "{{provider}} is not reachable at {{endpoint}}. Start it or change the role's provider.", provider:localProvider.name,endpoint:localProvider.endpoint })
    : agentCutOffLine(row.cutOffReason, t) || plainPreview || statusLabel
  const showHiddenAttention = !row.expanded && row.hiddenAttentionStatus && hiddenAttentionLabel

  return (
    <div
      ref={registerRef}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={row.selected}
      aria-expanded={row.hasChildren ? row.expanded : undefined}
      aria-label={[row.label, route?.label, statusLabel].filter(Boolean).join(', ')}
      tabIndex={focused ? 0 : -1}
      data-agent-row={row.nodeId}
      data-selected={row.selected ? 'true' : 'false'}
      onClick={() => onSelect(row)}
      className={[
        // The title line is the grid's first row: the disclosure and status dot centre on it, whatever the text size.
        'group grid w-full cursor-default grid-cols-[auto_minmax(0,1fr)] content-start gap-x-1.5 gap-y-0.5 rounded-md py-1.5 pr-2 text-left',
        'outline-none',
        row.selected ? 'bg-surface-selected' : 'hover:bg-surface-raised/50',
      ].join(' ')}
      style={{ paddingLeft: `${6 + (row.indent * 12)}px`, minHeight: `${AGENT_NAVIGATOR_ROW_HEIGHT}px` }}
    >
      <span className="col-start-1 row-start-1 flex items-center gap-1.5 self-center">
      {row.hasChildren ? (
        <button
          type="button"
          aria-label={disclosureLabel}
          aria-expanded={row.expanded}
          onClick={(event) => {
            event.stopPropagation()
            onToggle(row)
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.stopPropagation()
            onToggle(row)
          }}
          className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm text-text-tertiary hover:bg-surface-panel"
          data-ui="agent-navigator-disclosure"
        >
          <DisclosureGlyph expanded={row.expanded} />
        </button>
      ) : row.depth > 0 ? (
        <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      ) : null}

      <span
        aria-hidden="true"
        data-agent-status={row.status}
        className={agentStatusDotClass(row.status)}
      />
      </span>

      <span className="contents">
        <span className="col-start-2 row-start-1 flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-display text-[12px] font-medium text-text-primary">
            {row.label}
          </span>
          {durationLabel ? (
            <span className="shrink-0 font-mono text-[10px] tabular-nums text-text-tertiary">
              {durationLabel}
            </span>
          ) : null}
        </span>
        {route ? (
          // The provider is its logo; the model and the bare effort follow. The tooltip names all three.
          <span className="col-start-2 flex min-w-0 items-center gap-1 text-[10px] text-text-tertiary" title={route.label} data-ui="agent-navigator-route">
            <ProviderMark providerId={route.providerId} logoUrl={getLogoUrl(route.logoPath)} label={route.providerLabel} small />
            <span className="min-w-0 truncate">{route.modelLabel}</span>
            {route.effortLabel ? <><span aria-hidden="true">·</span><span className="shrink-0">{route.effortLabel}</span></> : null}
          </span>
        ) : null}
        <span className="col-start-2 flex min-w-0 items-baseline gap-1.5">
          {/* The Finished group already says Completed; other states keep their word. The row's
              accessible name always carries the status. */}
          {row.status === 'completed' ? null : (
            <span data-ui="agent-navigator-status-label" className="shrink-0 text-[10px] font-medium text-text-secondary">
              {statusLabel}
            </span>
          )}
          <span
            className="min-w-0 flex-1 truncate text-[11px] leading-tight text-text-muted"
            title={row.opaque ? row.visibilityReason || undefined : preview}
          >
            {row.opaque ? partialVisibilityLabel : preview}
          </span>
          {!row.expanded && row.hiddenDescendantCount > 0 ? (
            <span className="shrink-0 text-[10px] text-text-tertiary">
              {showHiddenAttention ? (
                <span className="text-warning">{hiddenAttentionLabel}</span>
              ) : hiddenLabel}
            </span>
          ) : null}
        </span>
      </span>
    </div>
  )
}

export default React.memo(AgentNavigatorRow)
