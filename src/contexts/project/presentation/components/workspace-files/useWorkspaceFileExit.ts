import { useEffect } from 'react'
import { useI18n } from '../../../../../presentation/i18n/useI18n'
import type { NotifyApp } from '../../../../../presentation/shared/notifications/appNotifications'
import { pendingWorkspaceFileDocuments, workspaceFileEditing } from './WorkspaceFileDocument'

export function useWorkspaceFileExit(notify: NotifyApp) {
  const { t } = useI18n()
  useEffect(() => {
    const api = window.cleancode?.workspaceFiles
    const exit = window.cleancode?.workspaceFileExit
    if (!api || !exit) return
    const pending = () => pendingWorkspaceFileDocuments(api)
    async function flush() {
      for (let documents = pending(); documents.length; documents = pending()) {
        const results = await Promise.all(documents.map((doc) => doc.finish()))
        const blocked = documents.find((_, i) => !results[i])
        if (!blocked) continue
        const { projectDirectory, gitBranch, path } = blocked.target
        const failedDraft = blocked.getSnapshot().draft
        notify({
          kind: 'warning',
          title: t('workspaceFiles.exitBlocked'),
          message: [projectDirectory, gitBranch, path].filter(Boolean).join(' · '),
          action: {
            icon: 'stop',
            tone: 'danger',
            label: t('workspaceFiles.discard'),
            onClick: () => {
              if (blocked.getSnapshot().draft === failedDraft) blocked.reload()
            }
          }
        })
        return false
      }
      return true
    }
    let preparing: Promise<boolean> | undefined
    const prepare = () =>
      (preparing ??= flush().finally(() => {
        preparing = undefined
      }))
    const unsubscribe = exit.onPrepare(prepare)
    const stopEditingState = exit.onEditingState(({ paused, timedOut }) => {
      workspaceFileEditing.setPaused(paused)
      if (timedOut)
        notify({
          kind: 'warning',
          title: t('workspaceFiles.exitTimedOut'),
          message: t('workspaceFiles.retryExit')
        })
    })
    let resuming = false
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!pending().length) return
      event.preventDefault()
      event.returnValue = false
      if (resuming) return
      resuming = true
      void prepare()
        .then((allow) => exit.finishUnload(allow))
        .finally(() => {
          resuming = false
        })
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      unsubscribe()
      stopEditingState()
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [notify, t])
}
