import { ArrowClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowClockwise'
import { useId } from 'react'

import { useI18n } from '../../../../presentation/i18n/useI18n'
import { TooltipLabel } from '../../../../presentation/shared/components/Tooltip'
import type { AgentMcpPresentationStatus } from '../view-models/agentProviderFeedback'

export function AgentMcpCapabilityToggle({
  enabled,
  onChange,
  onReconnect,
  pending,
  status = null
}: {
  readonly enabled: boolean
  readonly onChange: (enabled: boolean) => void
  readonly onReconnect?: () => void
  readonly pending: boolean
  readonly status?: AgentMcpPresentationStatus | null
}) {
  const { t } = useI18n()
  const statusDescriptionId = useId()
  const capabilityTooltip = t('agent.mcpTooltip')
  const visibleStatus = enabled ? status : null
  const statusLabel = visibleStatus ? t(`agent.mcpStatus.${visibleStatus}`) : null
  return (
    <span className="agent-mcp-capability nodrag">
      <TooltipLabel
        content={
          <span className="agent-mcp-capability__tooltip">
            {statusLabel ? <strong>{statusLabel}</strong> : null}
            <span>{capabilityTooltip}</span>
          </span>
        }
        align="center"
        side="bottom"
      >
        <button
          className="agent-mcp-capability__switch nodrag"
          type="button"
          role="switch"
          aria-busy={pending}
          aria-checked={enabled}
          aria-describedby={statusLabel ? statusDescriptionId : undefined}
          aria-label={t('agent.mcpName')}
          disabled={pending}
          onClick={(event) => {
            event.stopPropagation()
            onChange(!enabled)
          }}
        >
          <span className="agent-mcp-capability__icon-wrap" aria-hidden="true">
            <McpGlyph />
            {visibleStatus ? (
              <span className="agent-mcp-capability__status-dot" data-state={visibleStatus} />
            ) : null}
          </span>
          <span className="agent-mcp-capability__label">{t('agent.mcpName')}</span>
          <span className="agent-mcp-capability__track" aria-hidden="true">
            <span className="agent-mcp-capability__thumb" />
          </span>
        </button>
      </TooltipLabel>
      {enabled && (status === 'degraded' || status === 'unavailable') && onReconnect ? (
        <TooltipLabel content={t('agent.mcpReconnectHint')} side="bottom">
          <button
            className="agent-mcp-capability__reconnect nodrag"
            type="button"
            aria-label={t('agent.mcpReconnect')}
            aria-description={t('agent.mcpReconnectHint')}
            disabled={pending}
            onClick={(event) => {
              event.stopPropagation()
              onReconnect()
            }}
          >
            <ArrowClockwiseIcon
              aria-hidden="true"
              data-icon-glyph="arrow-clockwise"
              data-icon-role="restart"
              data-icon-weight="bold"
              focusable="false"
              size={13}
              weight="bold"
            />
          </button>
        </TooltipLabel>
      ) : null}
      {statusLabel ? (
        <span className="sr-only" id={statusDescriptionId}>
          {statusLabel}
        </span>
      ) : null}
    </span>
  )
}

function McpGlyph() {
  return (
    <svg
      className="agent-mcp-capability__icon"
      viewBox="0 0 195 195"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="12"
      aria-hidden="true"
    >
      <path d="M25 97.8528L92.8823 29.9706C102.255 20.598 117.451 20.598 126.823 29.9706C136.196 39.3431 136.196 54.5391 126.823 63.9117L75.5581 115.177" />
      <path d="M76.2653 114.47L126.823 63.9117C136.196 54.5391 151.392 54.5391 160.765 63.9117L161.118 64.2652C170.491 73.6378 170.491 88.8338 161.118 98.2063L99.7248 159.6C96.6006 162.724 96.6006 167.789 99.7248 170.913L112.331 183.52" />
      <path d="M109.853 46.9411L59.6482 97.1457C50.2757 106.518 50.2757 121.714 59.6482 131.087C69.0208 140.459 84.2168 140.459 93.5894 131.087L143.794 80.8822" />
    </svg>
  )
}
