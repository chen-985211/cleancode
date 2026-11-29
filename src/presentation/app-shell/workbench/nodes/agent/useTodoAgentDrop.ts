import { useLayoutEffect, useRef, useState, type DragEvent, type RefObject } from 'react'
import type { AgentSessionSnapshot } from '../../../../../contexts/agent/application/dto/AgentSessionProtocol'
import { isProjectTodoDrag, takeTodoDrag } from '../../../../../contexts/todo/presentation/todoDrag'
import { readTodoDropMode } from '../../../../../contexts/todo/presentation/todoDropPreference'
import { useI18n } from '../../../../i18n/useI18n'
import { useOptionalNotifications } from '../../../app-features/notifications/useNotifications'
import type { AgentPromptWriter } from '../../../coordinators/useAgentTerminalView'

export function useTodoAgentDrop(
  projectId: string | undefined,
  agentName: string,
  session: AgentSessionSnapshot | null,
  writer: RefObject<AgentPromptWriter | null>
) {
  const { t } = useI18n()
  const notifications = useOptionalNotifications()
  const [hovered, setHovered] = useState(false)
  const scope = useRef(0)
  const tail = useRef(Promise.resolve())
  const launch = session?.runtime.launch
  const launchId =
    session?.projectId === projectId &&
    session?.runtime.terminal.status === 'running' &&
    launch?.status === 'running'
      ? launch.launchId
      : null
  useLayoutEffect(
    () => () => {
      scope.current++
    },
    [projectId, session?.sessionId, launchId, launch?.generation]
  )

  function over(event: DragEvent) {
    if (!isProjectTodoDrag(event.dataTransfer, projectId)) return
    event.preventDefault()
    event.stopPropagation()
    const ready = !!launchId && !!writer.current
    event.dataTransfer.dropEffect = ready ? 'copy' : 'none'
    setHovered(ready)
  }

  function drop(event: DragEvent) {
    const readSource = takeTodoDrag(event.dataTransfer, projectId)
    if (!readSource) return
    event.preventDefault()
    event.stopPropagation()
    setHovered(false)
    const epoch = scope.current
    const paste = writer.current
    const submit = readTodoDropMode() === 'send'
    tail.current = tail.current
      .then(async () => {
        const api = window.cleancode
        if (!launchId || !launch || !paste || !api || scope.current !== epoch)
          throw new Error('Agent is unavailable.')
        const source = await readSource()
        const content = await api.prepareTodoForAgent(source)
        if (scope.current !== epoch || writer.current !== paste)
          throw new Error('Agent changed during drop.')
        const text = [content.title, content.note, ...content.links]
          .filter((part) => part.trim())
          .join('\n')
        await paste(
          {
            text,
            imagePaths: content.imagePaths,
            imageReferenceHeading: t('todo.imageReferences')
          },
          { launchId, generation: launch.generation },
          submit
        )
      })
      .catch(() => {
        notifications.notify({
          kind: 'warning',
          title: t('todo.dropFailed', { agent: agentName }),
          autoDismissMs: 6000
        })
      })
  }

  return {
    'data-todo-drop-target': (hovered && !!launchId) || undefined,
    onDragOverCapture: over,
    onDragLeaveCapture: (event: DragEvent) => {
      if (
        !(event.relatedTarget instanceof Node) ||
        !event.currentTarget.contains(event.relatedTarget)
      )
        setHovered(false)
    },
    onDropCapture: drop
  }
}
