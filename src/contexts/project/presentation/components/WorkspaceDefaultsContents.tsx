import { useState, type ComponentProps, type ReactNode, type MouseEvent } from 'react'
import { FolderIcon } from '@phosphor-icons/react/dist/csr/Folder'
import { GlobeIcon } from '@phosphor-icons/react/dist/csr/Globe'
import { RobotIcon } from '@phosphor-icons/react/dist/csr/Robot'
import { MinusIcon } from '@phosphor-icons/react/dist/csr/Minus'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { XIcon } from '@phosphor-icons/react/dist/csr/X'
import type { BlockTemplateSnapshot } from '../../../block-graph/application/dto/BlockTemplateSnapshot'
import {
  MAX_WORKSPACE_DEFAULT_AGENTS,
  MAX_WORKSPACE_QUICK_EXECUTION_TEMPLATES,
  type WorkspaceDefaults
} from '../../application/dto/WorkspaceInitializationDetails'
import { useI18n } from '../../../../presentation/i18n/useI18n'
import { ApplicationSettingsSwitch } from '../../../../presentation/shared/components/ApplicationSettingsSwitch'
import {
  WorkbenchIcon,
  type WorkbenchIconRole
} from '../../../../presentation/shared/components/WorkbenchIcons'
import { WorkspaceDefaultsPicker } from './WorkspaceDefaultsPicker'
import { WorkspaceDefaultsButton, WorkspaceDefaultsRows } from './WorkspaceDefaultsMotion'

const templateIconRoles = {
  terminal: 'terminal',
  workflow: 'workflow',
  combination: 'terminal-group'
} satisfies Record<BlockTemplateSnapshot['type'], WorkbenchIconRole>

export interface WorkspaceDefaultsCatalog {
  readonly agentStatus?: ReactNode
  readonly templateStatus?: ReactNode
  readonly templates:
    | readonly {
        readonly id: string
        readonly name: string
        readonly type: BlockTemplateSnapshot['type']
        readonly source: 'project' | 'global'
      }[]
    | undefined
  readonly providers:
    | readonly {
        readonly id: string
        readonly name: string
        readonly icon: ReactNode
      }[]
    | undefined
}
export function WorkspaceDefaultsContents({
  value,
  agentStatus,
  templateStatus,
  templates: loadedTemplates,
  providers: loadedProviders,
  onChange
}: WorkspaceDefaultsCatalog & {
  readonly value: WorkspaceDefaults
  readonly onChange: (value: WorkspaceDefaults) => void
}) {
  const { t } = useI18n()
  const templates = loadedTemplates ?? []
  const providers = loadedProviders ?? []
  const quickExecutionLimitReached =
    value.templates.filter((item) => item.addToQuickExecution).length >=
    MAX_WORKSPACE_QUICK_EXECUTION_TEMPLATES
  function toggleTemplateOption(
    templateId: string,
    option: 'runAfterPlacement' | 'addToQuickExecution'
  ) {
    onChange({
      ...value,
      templates: value.templates.map((item) =>
        item.templateId === templateId ? { ...item, [option]: !item[option] } : item
      )
    })
  }
  const total = value.agents.reduce((sum, agent) => sum + agent.count, 0)
  return (
    <div
      role="group"
      aria-label={t('settings.creation.defaults')}
      className="workspace-defaults-sections"
    >
      <DefaultsSection
        titleKey="workspaceDefaults.agent"
        ready={loadedProviders !== undefined}
        status={agentStatus}
        hint={
          total >= MAX_WORKSPACE_DEFAULT_AGENTS
            ? t('workspaceDefaults.agentLimit', { count: MAX_WORKSPACE_DEFAULT_AGENTS })
            : undefined
        }
        picker={{
          label: t('workspaceDefaults.addAgent'),
          groups: [
            {
              name: t('workspaceDefaults.agent'),
              empty: t('workspaceDefaults.noProviders'),
              choices: providers.map((provider) => ({
                ...provider,
                selected:
                  total >= MAX_WORKSPACE_DEFAULT_AGENTS ||
                  value.agents.some((agent) => agent.providerId === provider.id)
              }))
            }
          ],
          onAdd: (providerId) =>
            onChange({ ...value, agents: [...value.agents, { providerId, count: 1 }] })
        }}
        rows={value.agents.map((agent) => {
          const provider = providers.find((item) => item.id === agent.providerId)
          const name =
            provider?.name ?? t('workspaceDefaults.unavailable', { name: agent.providerId })
          return {
            id: agent.providerId,
            content: (
              <div className="workspace-defaults-row">
                <span className="workspace-defaults-glyph">
                  {provider?.icon ?? <RobotIcon size={20} aria-hidden="true" />}
                </span>
                <span className="workspace-defaults-name">{name}</span>
                <Quantity
                  name={name}
                  count={agent.count}
                  maximum={MAX_WORKSPACE_DEFAULT_AGENTS - total + agent.count}
                  onChange={(count) =>
                    onChange({
                      ...value,
                      agents: value.agents.map((item) =>
                        item.providerId === agent.providerId ? { ...item, count } : item
                      )
                    })
                  }
                />
                <WorkspaceDefaultsButton
                  className="workspace-defaults-remove"
                  aria-label={t('workspaceDefaults.remove', { name })}
                  onClick={(event) => {
                    focusAdd(event)
                    onChange({
                      ...value,
                      agents: value.agents.filter((item) => item.providerId !== agent.providerId)
                    })
                  }}
                >
                  <XIcon size={15} aria-hidden="true" />
                </WorkspaceDefaultsButton>
              </div>
            )
          }
        })}
      />
      <DefaultsSection
        titleKey="workspaceDefaults.templates"
        ready={loadedTemplates !== undefined}
        status={templateStatus}
        columns={
          <div className="workspace-defaults-template-options">
            <span>{t('workspaceDefaults.runHint')}</span>
            <span>{t('quickExecution.label')}</span>
          </div>
        }
        hint={
          quickExecutionLimitReached
            ? t('workspaceDefaults.templateHint', {
                count: MAX_WORKSPACE_QUICK_EXECUTION_TEMPLATES
              })
            : undefined
        }
        picker={{
          label: t('workspaceDefaults.addTemplate'),
          groups: (['project', 'global'] as const).map((source) => ({
            name: t(
              source === 'project'
                ? 'workspaceDefaults.projectSource'
                : 'workspaceDefaults.globalSource'
            ),
            empty: t('workspaceDefaults.emptySource'),
            choices: templates
              .filter((item) => item.source === source)
              .map((template) => ({
                ...template,
                icon: <WorkbenchIcon role={templateIconRoles[template.type]} size={18} />,
                selected: value.templates.some((item) => item.templateId === template.id)
              }))
          })),
          onAdd: (templateId) =>
            onChange({
              ...value,
              templates: [...value.templates, { templateId, runAfterPlacement: false }]
            })
        }}
        rows={value.templates.map((selected) => {
          const template = templates.find((item) => item.id === selected.templateId)
          const name =
            template?.name ?? t('workspaceDefaults.unavailable', { name: selected.templateId })
          const source = template?.source
          return {
            id: selected.templateId,
            content: (
              <div className="workspace-defaults-row">
                <span className="workspace-defaults-glyph">
                  <WorkbenchIcon
                    role={template ? templateIconRoles[template.type] : 'warning'}
                    size={20}
                  />
                </span>
                <div className="workspace-defaults-name">
                  <span title={name}>{name}</span>
                  {source ? (
                    <small>
                      {source === 'project' ? (
                        <FolderIcon size={12} aria-hidden="true" />
                      ) : (
                        <GlobeIcon size={12} aria-hidden="true" />
                      )}
                      {t(
                        source === 'project'
                          ? 'workspaceDefaults.projectSource'
                          : 'workspaceDefaults.globalSource'
                      )}
                    </small>
                  ) : null}
                </div>
                <div className="workspace-defaults-template-options">
                  <ApplicationSettingsSwitch
                    checked={selected.runAfterPlacement}
                    label={t('workspaceDefaults.run', { name })}
                    onClick={() => toggleTemplateOption(selected.templateId, 'runAfterPlacement')}
                  />
                  <ApplicationSettingsSwitch
                    checked={selected.addToQuickExecution === true}
                    disabled={quickExecutionLimitReached && !selected.addToQuickExecution}
                    label={t('workspaceDefaults.addToQuickExecution', { name })}
                    onClick={() => toggleTemplateOption(selected.templateId, 'addToQuickExecution')}
                  />
                </div>
                <WorkspaceDefaultsButton
                  className="workspace-defaults-remove"
                  aria-label={t('workspaceDefaults.remove', { name })}
                  onClick={(event) => {
                    focusAdd(event)
                    onChange({
                      ...value,
                      templates: value.templates.filter(
                        (item) => item.templateId !== selected.templateId
                      )
                    })
                  }}
                >
                  <XIcon size={15} aria-hidden="true" />
                </WorkspaceDefaultsButton>
              </div>
            )
          }
        })}
      />
    </div>
  )
}

function DefaultsSection({
  titleKey,
  ready,
  status,
  rows,
  picker,
  columns,
  hint
}: {
  readonly ready: boolean
  readonly status?: ReactNode
  readonly titleKey: 'workspaceDefaults.agent' | 'workspaceDefaults.templates'
  readonly rows: ComponentProps<typeof WorkspaceDefaultsRows>['rows']
  readonly picker: ComponentProps<typeof WorkspaceDefaultsPicker>
  readonly columns?: ReactNode
  readonly hint?: string
}) {
  const { t } = useI18n()
  const title = t(titleKey)
  return (
    <section className="settings-group-surface" aria-label={title} data-setting={titleKey}>
      <header>
        <h3>{title}</h3>
        {ready && rows.length > 0 && columns}
        {!ready && status}
        <WorkspaceDefaultsPicker {...picker} disabled={!ready || Boolean(status)} />
      </header>
      {ready && status}
      {ready && hint && <p className="workspace-defaults-limit">{hint}</p>}
      {ready && <WorkspaceDefaultsRows rows={rows} />}
    </section>
  )
}

function Quantity({
  name,
  count,
  maximum,
  onChange
}: {
  readonly name: string
  readonly count: number
  readonly maximum: number
  readonly onChange: (count: number) => void
}) {
  const { t } = useI18n()
  const [text, setText] = useState(String(count))
  const [previous, setPrevious] = useState(count)
  if (previous !== count) {
    setPrevious(count)
    setText(String(count))
  }
  return (
    <div className="workspace-defaults-quantity">
      <WorkspaceDefaultsButton
        disabled={count <= 1}
        aria-label={t('workspaceDefaults.decrease', { name })}
        onClick={() => onChange(count - 1)}
      >
        <MinusIcon size={12} aria-hidden="true" />
      </WorkspaceDefaultsButton>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={maximum}
        step={1}
        aria-label={t('workspaceDefaults.quantity', { name })}
        value={text}
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          const parsed = Number(next)
          if (Number.isInteger(parsed) && parsed >= 1 && parsed <= maximum) onChange(parsed)
        }}
        onBlur={() => setText(String(count))}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            setText(String(count))
          }
        }}
      />
      <WorkspaceDefaultsButton
        disabled={count >= maximum}
        aria-label={t('workspaceDefaults.increase', { name })}
        onClick={() => onChange(count + 1)}
      >
        <PlusIcon size={12} aria-hidden="true" />
      </WorkspaceDefaultsButton>
    </div>
  )
}

function focusAdd(event: MouseEvent<HTMLButtonElement>) {
  event.currentTarget
    .closest('section')
    ?.querySelector<HTMLButtonElement>('.workspace-defaults-add')
    ?.focus({ preventScroll: true })
}
