import { ListBulletsIcon } from '@phosphor-icons/react/dist/csr/ListBullets'
import { TreeStructureIcon } from '@phosphor-icons/react/dist/csr/TreeStructure'
import { useI18n } from '../../../../../presentation/i18n/useI18n'

export type WorkspaceFileLayout = 'list' | 'tree'

export function WorkspaceFileLayoutToggle({
  layout,
  onChange
}: {
  readonly layout: WorkspaceFileLayout
  readonly onChange: (layout: WorkspaceFileLayout) => void
}) {
  const { t } = useI18n()
  const tree = layout === 'tree'
  const label = t(tree ? 'workspaceFiles.showList' : 'workspaceFiles.showTree')
  const Icon = tree ? ListBulletsIcon : TreeStructureIcon
  return (
    <button
      type="button"
      className="icon-button icon-button--small"
      title={label}
      aria-label={label}
      onClick={() => onChange(tree ? 'list' : 'tree')}
    >
      <Icon size={16} aria-hidden="true" />
    </button>
  )
}
