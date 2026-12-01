import { useId } from 'react'
import { BranchWorkspaceForm } from '../../../contexts/project/presentation/components/BranchWorkspaceForm'
import { useBranchWorkspaceForm } from '../../../contexts/project/presentation/view-models/useBranchWorkspaceForm'
import { useI18n } from '../../i18n/useI18n'

export function TodoWorkspaceAction({
  branchName,
  projectDirectory,
  onCreate
}: {
  branchName: string
  projectDirectory: string
  onCreate: (branchName: string, baseBranch: string) => Promise<boolean>
}) {
  const { t } = useI18n()
  const id = useId()
  const anchor = '--todo-workspace-' + id
  const form = useBranchWorkspaceForm(projectDirectory, onCreate)
  const { triggerRef, open, dismiss, isOpen, isSubmitting } = form
  return (
    <>
      <button
        type="button"
        className="todo-create-workspace"
        ref={triggerRef}
        disabled={isSubmitting}
        style={{ anchorName: anchor }}
        aria-haspopup="dialog"
        aria-controls={isOpen ? id : undefined}
        aria-expanded={isOpen}
        onClick={() => (isOpen ? dismiss() : open(branchName))}
      >
        {t('todo.createWorkspace')}
      </button>
      <BranchWorkspaceForm id={id} anchorName={anchor} form={form} />
    </>
  )
}
