import {
  useCallback,
  useEffect,
  type DragEvent,
  useImperativeHandle,
  type Ref,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { useI18n } from '../../../presentation/i18n/useI18n'
import { AnchoredSurfaceMotion } from '../../../presentation/shared/components/SurfaceMotion'
import { RightPanelResizeHandle } from '../../../presentation/shared/components/RightPanelResizeHandle'
import { useOutsidePointerDismiss } from '../../../presentation/shared/hooks/useOutsidePointerDismiss'
import { TooltipLabel } from '../../../presentation/shared/components/Tooltip'
import type { TodoApi, TodoImage } from '../application/ProjectTodos'
import {
  hasTodoContent,
  todosInStatus,
  todoStates,
  type TodoDraft,
  type TodoDropSide,
  type TodoItem
} from '../domain/ProjectTodoList'
import { blankTodo, TodoSession } from './TodoSession'
import { TodoRow } from './TodoRow'
import { useTodoReorderMotion } from './useTodoReorderMotion'
import { useTodoCaptureMotion } from './useTodoCaptureMotion'
import { useTodoReadingPosition } from './useTodoReadingPosition'
import { classifyTodoPaste } from './todoPaste'
import { draggedTodoRow } from './todoDrag'
import './project-todos.css'
import './todo-drawer-header.css'
import './todo-card-interactions.css'

const widthKey = 'cleancode.todo.drawerWidth'
const minDrawerWidth = 284
const defaultDrawerWidth = 428
export interface ProjectTodoDrawerHandle {
  readonly open: boolean
  close: () => void
}

export function ProjectTodoDrawer({
  projectId,
  api,
  canvasWidth = window.innerWidth,
  reservedCanvasWidth = 0,
  availableWidthOnRight = 0,
  onCover,
  renderWorkspaceAction,
  ref
}: {
  projectId: string
  api: TodoApi
  canvasWidth?: number
  reservedCanvasWidth?: number
  availableWidthOnRight?: number
  renderWorkspaceAction?: (branchName: string) => ReactNode
  onCover?: (dock: HTMLElement) => void | (() => void)
  ref?: Ref<ProjectTodoDrawerHandle>
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const overFiles = availableWidthOnRight > 0
  useImperativeHandle(ref, () => ({ open, close: () => setOpen(false) }), [open])
  const [preferredWidth, setWidth] = useState(() =>
    Math.max(minDrawerWidth, Number(window.localStorage.getItem(widthKey)) || defaultDrawerWidth)
  )
  const maxWidth = overFiles
    ? availableWidthOnRight
    : Math.max(1, Math.floor(Math.min(canvasWidth * 0.64, canvasWidth - reservedCanvasWidth)))
  const width = Math.min(preferredWidth, maxWidth)
  function saveWidth(value: number) {
    setWidth(value)
    window.localStorage.setItem(widthKey, String(value))
  }
  const [sessions] = useState(() => new Map<string, TodoSession>())
  const session = useMemo(() => {
    let found = sessions.get(projectId)
    if (!found) {
      found = new TodoSession(api, projectId)
      sessions.set(projectId, found)
    }
    return found
  }, [api, projectId, sessions])
  const state = useSyncExternalStore(session.subscribe, session.snapshot)
  useEffect(() => {
    if (!api.onTodosChanged) {
      session.start()
      return
    }
    const unsubscribe = api.onTodosChanged((changedProjectId) => {
      if (changedProjectId === session.projectId) session.refresh()
    })
    session.refresh()
    return unsubscribe
  }, [api, session])
  useEffect(() => {
    const flush = () => sessions.forEach((project) => project.flushOnPageHide())
    const unsubscribe = api.onTodoPageHide?.(flush)
    if (!unsubscribe) window.addEventListener('pagehide', flush)
    return () => {
      if (unsubscribe) unsubscribe()
      else window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [api, sessions])
  const dock = useRef<HTMLDivElement>(null)
  const shell = useRef<HTMLElement | null>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const [header, setHeader] = useState<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const host = dock.current?.closest<HTMLElement>('.app-shell')
    shell.current = host ?? null
    return () => {
      host?.style.removeProperty('--cc-todo-drawer-visible-width')
      host?.removeAttribute('data-todo-drawer-layout')
    }
  }, [])
  const syncVisibleWidth = useCallback(
    (progress: number) => {
      const host = shell.current
      if (!host) return
      host.style.setProperty('--cc-todo-drawer-visible-width', `${width * progress}px`)
      const layout = overFiles || progress === 0 ? undefined : progress === 1 ? 'open' : 'moving'
      if (host.dataset.todoDrawerLayout !== layout) {
        if (layout) host.dataset.todoDrawerLayout = layout
        else delete host.dataset.todoDrawerLayout
      }
    },
    [overFiles, width]
  )
  useLayoutEffect(() => {
    if (open && !dock.current?.contains(document.activeElement)) {
      closeButton.current?.focus({ preventScroll: true })
    }
  }, [open])
  useLayoutEffect(() => {
    if (open && dock.current) return onCover?.(dock.current)
  }, [open, onCover])
  function closeFromDrawer() {
    setOpen(false)
    toggle.current?.focus({ preventScroll: true })
  }
  const counts = useMemo(() => {
    const byStatus = { todo: 0, active: 0, done: 0 }
    for (const item of state.items) byStatus[item.status] += 1
    return byStatus
  }, [state.items])
  const completed = counts.done
  const listReady = !state.loading && !state.loadFailed
  const label = t(open ? 'todo.close' : 'todo.open')
  return (
    <>
      <TooltipLabel content={label}>
        <button
          ref={toggle}
          type="button"
          className="todo-opener"
          aria-label={label}
          aria-expanded={open}
          aria-controls="project-todo-drawer"
          aria-description={t('todo.count', { completed, total: state.items.length })}
          onClick={() => setOpen((v) => !v)}
        >
          {!listReady ? (
            '…'
          ) : (
            <>
              <span className="todo-count" key={`done-${completed}`}>
                {String(completed).padStart(2, '0')}
              </span>
              <span className="todo-count-divider">/</span>
              <span className="todo-count" key={`total-${state.items.length}`}>
                {String(state.items.length).padStart(2, '0')}
              </span>
            </>
          )}
        </button>
      </TooltipLabel>
      <div
        ref={dock}
        className="project-todo-dock"
        style={{ width }}
        data-over-adjacent-panel={overFiles || undefined}
      >
        <AnchoredSurfaceMotion
          open={open}
          springPreset="sliding-panel-right"
          onSpringProgress={syncVisibleWidth}
          role="complementary"
          id="project-todo-drawer"
          className="project-todo-drawer anchored-surface-motion"
          aria-label={t('todo.list')}
          onKeyDown={(e) => {
            if (
              e.key === 'Escape' &&
              !e.defaultPrevented &&
              !e.nativeEvent.isComposing &&
              e.nativeEvent.keyCode !== 229
            ) {
              e.stopPropagation()
              closeFromDrawer()
            }
          }}
        >
          <div className="todo-drawer-header" ref={setHeader}>
            {listReady && (
              <ul className="todo-status-counts" aria-label={t('todo.statusCounts')}>
                {todoStates.map((status) => {
                  const count = counts[status]
                  const description = t('todo.statusCount', { status: t(`todo.${status}`), count })
                  return (
                    <TooltipLabel key={status} content={description} side="bottom">
                      <li data-status={status} aria-label={description} tabIndex={0}>
                        {count}
                      </li>
                    </TooltipLabel>
                  )
                })}
              </ul>
            )}
            <button
              type="button"
              className="todo-close"
              aria-label={t('todo.close')}
              ref={closeButton}
              onClick={closeFromDrawer}
            >
              <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
            </button>
          </div>
          <RightPanelResizeHandle
            edge={overFiles ? 'right' : 'left'}
            className="todo-resize"
            controls="project-todo-drawer"
            label={t('todo.resize')}
            width={width}
            minWidth={Math.min(minDrawerWidth, maxWidth)}
            maxWidth={maxWidth}
            onResize={saveWidth}
            onReset={() => saveWidth(defaultDrawerWidth)}
          />
          {state.loading && !state.loadFailed ? (
            <span role="status" className="todo-feedback">
              {t('todo.loading')}
            </span>
          ) : null}
          {listReady && (
            <TodoRows
              session={session}
              renderWorkspaceAction={renderWorkspaceAction}
              key={projectId}
              header={header}
              items={state.items}
              showCompleted={state.showCompleted}
              expandedId={state.expandedId}
            />
          )}
          {(state.loadFailed || state.saveFailed) && (
            <div role="alert" className="todo-feedback">
              {t(state.loadFailed ? 'todo.loadFailed' : 'todo.saveFailed')}{' '}
              <button onClick={() => session.retry()}>{t('todo.retry')}</button>
            </div>
          )}
        </AnchoredSurfaceMotion>
      </div>
    </>
  )
}
function TodoRows({
  session,
  renderWorkspaceAction,
  header,
  items,
  showCompleted,
  expandedId
}: {
  session: TodoSession
  renderWorkspaceAction?: (branchName: string) => ReactNode
  header: HTMLDivElement | null
  items: TodoItem[]
  showCompleted: boolean
  expandedId: string | null
}) {
  const { t } = useI18n()
  const [editor, setEditor] = useState<{
    item: TodoDraft
    base: TodoDraft
    capture: boolean
  } | null>(null)
  const draft = editor?.item
  const scroll = useRef<HTMLDivElement>(null),
    groups = useRef<HTMLDivElement>(null)
  const capture = useRef<HTMLDivElement>(null)
  const prepareCapture = useTodoCaptureMotion(capture, scroll)
  const capturePositions = useTodoReorderMotion(scroll)
  const [insertion, setInsertion] = useState<{ id: string; side: TodoDropSide } | null>(null)
  const focusAfterEdit = useRef<string | null>(null)
  const newButton = useRef<HTMLButtonElement>(null)
  const newLine = editor?.capture
  const listed = newLine ? items.filter((item) => item.id !== draft?.id) : items
  const sections = todoStates
    .filter((status) => showCompleted || status !== 'done')
    .map((status) => ({ status, rows: todosInStatus(listed, status) }))
    .filter(({ rows }) => rows.length > 0)
  useTodoReadingPosition(scroll, groups, session.reading)
  useOutsidePointerDismiss({
    active: Boolean(draft),
    isInside: (target) =>
      target instanceof Element &&
      (!target.closest('#project-todo-drawer') ||
        Boolean(target.closest('.todo-row, .todo-resize, .todo-new, .todo-close'))),
    onDismiss: () => edit(null),
    pointerPolicy: 'passthrough'
  })
  useLayoutEffect(() => {
    const selector = focusAfterEdit.current
    if (!selector) return
    focusAfterEdit.current = null
    const target = groups.current?.querySelector<HTMLButtonElement>(selector) ?? newButton.current
    target?.focus({ preventScroll: true })
  }, [draft, items, expandedId])
  function edit(item: TodoDraft | null, continuing = false) {
    const saved = draft && session.find(draft.id)
    if (newLine) prepareCapture(saved ? [saved.id] : [], continuing)
    session.setExpanded(item?.id ?? saved?.id ?? null)
    setEditor(item ? { item, base: item, capture: !('createdAt' in item) } : null)
  }
  function change(next: TodoDraft, displayed: TodoDraft, images?: TodoImage[]) {
    // A temporarily empty existing editor still owns its saved row. Only the menu removes it.
    const save = newLine || hasTodoContent(next)
    if (save) session.change(next, images, editor?.item.id === next.id ? editor.base : displayed)
    setEditor((current) =>
      current?.item.id === next.id
        ? { ...current, item: next, base: save ? next : current.base }
        : current
    )
  }
  function split(lines: string[]) {
    if (!newLine || !draft) return
    const parts = lines.map((line) => {
      const { text, links } = classifyTodoPaste(line, '')
      return { ...blankTodo(), text, links }
    })
    // The captured draft already occupies the oldest insertion slot in this batch.
    const retained = parts[parts.length - 1]
    retained.id = draft.id
    retained.branchName = draft.branchName
    prepareCapture(
      parts.map((part) => part.id),
      false
    )
    focusAfterEdit.current = `[data-todo-edit="${parts[0].id}"]`
    session.change(parts.reverse(), [], editor?.base)
    session.setExpanded(null)
    setEditor(null)
  }
  function finish(itemId: string) {
    focusAfterEdit.current = `[data-todo-edit="${itemId}"]`
    if (draft?.id === itemId) edit(null)
    else if (expandedId === itemId) session.setExpanded(null)
  }
  function collapse(itemId: string) {
    focusAfterEdit.current = `[data-todo-edit="${itemId}"]`
    if (draft?.id === itemId) edit(null)
    session.setExpanded(null)
  }
  function move(id: string, anchorId: string, side: TodoDropSide) {
    capturePositions(id)
    session.move(id, anchorId, side)
  }
  function sortAt(event: DragEvent, dropping: boolean) {
    const id = draggedTodoRow(event.dataTransfer, session, dropping)
    const row =
      event.target instanceof Element && event.target.closest<HTMLElement>('[data-todo-position]')
    const anchorId = row && row.dataset.todoPosition
    if (
      !id ||
      !anchorId ||
      id === anchorId ||
      session.find(id)?.status !== session.find(anchorId)?.status
    ) {
      setInsertion(null)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    const bounds = row.getBoundingClientRect()
    const side = event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
    if (dropping) {
      setInsertion(null)
      move(id, anchorId, side)
    } else if (insertion?.id !== anchorId || insertion.side !== side)
      setInsertion({ id: anchorId, side })
  }
  function startNew() {
    if (scroll.current) scroll.current.scrollTop = 0
    edit(blankTodo(), Boolean(newLine))
  }
  function row(source: TodoDraft, captureRow = false) {
    const item = draft?.id === source.id ? draft : source
    const stored = captureRow ? session.find(item.id) : source
    return (
      <TodoRow
        item={item}
        branchName={(stored ?? item).branchName ?? ''}
        onBranchChange={(branchName) => {
          // Branch edits are independent of any unfinished title or note in the editor.
          if (stored) session.change({ ...stored, branchName }, [], stored)
          setEditor((current) =>
            current?.item.id === item.id
              ? {
                  ...current,
                  item: { ...current.item, branchName },
                  base: { ...current.base, branchName }
                }
              : current
          )
        }}
        renderWorkspaceAction={renderWorkspaceAction}
        session={session}
        saved={Boolean(stored)}
        capture={captureRow}
        onChange={(next, images) => change(next, item, images)}
        onSplit={split}
        expanded={expandedId === item.id}
        editing={draft?.id === item.id}
        onEdit={() => edit(item)}
        onFinish={finish}
        onCollapse={collapse}
        onNext={startNew}
        onStatus={(status) => {
          const willHide = status === 'done' && !showCompleted
          if (captureRow) {
            change({ ...item, status }, item)
            if (!willHide) return
            edit(null)
          } else {
            capturePositions(item.id)
            if (editor?.item.id === item.id) {
              if (willHide) edit(null)
              else
                setEditor({
                  ...editor,
                  item: { ...editor.item, status },
                  base: { ...editor.base, status }
                })
            }
            const saved = session.find(item.id)
            if (saved) session.change({ ...saved, status })
          }
          focusAfterEdit.current = `[data-todo-status="${item.id}"]`
        }}
      />
    )
  }
  return (
    <>
      {header &&
        !newLine &&
        items.some((item) => item.status === 'done') &&
        createPortal(
          <button
            type="button"
            className="todo-completed-toggle"
            aria-label={t(showCompleted ? 'todo.hideCompleted' : 'todo.showCompleted')}
            aria-expanded={showCompleted}
            onClick={() => {
              if (draft) edit(null)
              session.setShowCompleted(!showCompleted)
            }}
          >
            {t(showCompleted ? 'todo.hide' : 'todo.show')}
          </button>,
          header
        )}
      <div className="todo-capture" ref={capture}>
        {newLine && draft ? (
          row(draft, true)
        ) : (
          <button type="button" className="todo-new" ref={newButton} onClick={startNew}>
            <PlusIcon aria-hidden="true" size={15} />
            {t('todo.quick')}
          </button>
        )}
      </div>
      <div className="todo-scroll" ref={scroll}>
        <div
          className="todo-groups"
          ref={groups}
          onDragOver={(event) => sortAt(event, false)}
          onDrop={(event) => sortAt(event, true)}
          onDragLeave={(event) => {
            if (
              !(event.relatedTarget instanceof Node) ||
              !event.currentTarget.contains(event.relatedTarget)
            )
              setInsertion(null)
          }}
          onDragEnd={() => setInsertion(null)}
          onKeyDown={(event) => {
            const target = event.target
            if (
              !event.altKey ||
              !['ArrowUp', 'ArrowDown'].includes(event.key) ||
              !(target instanceof HTMLElement) ||
              !target.dataset.todoEdit
            )
              return
            const id = target.dataset.todoEdit
            const status = session.find(id)?.status
            const rows = sections.find((section) => section.status === status)?.rows ?? []
            const previous = event.key === 'ArrowUp'
            const index = rows.findIndex((row) => row.id === id)
            const neighbor = rows[index + (previous ? -1 : 1)]
            event.preventDefault()
            if (neighbor) {
              focusAfterEdit.current = `[data-todo-edit="${id}"]`
              move(id, neighbor.id, previous ? 'before' : 'after')
            }
          }}
        >
          {/* Named regions own their rows in the accessibility tree. The shared DOM
              parent keeps each row, its focus and its loaded previews alive on regroup. */}
          {sections.map(({ status, rows }) => (
            <section
              key={status}
              aria-label={t(`todo.${status}`)}
              aria-owns={rows.map((item) => 'todo-entry-' + item.id).join(' ')}
            />
          ))}
          {sections.flatMap(({ rows }) =>
            rows.map((item) => (
              <div
                className="todo-list-entry"
                id={'todo-entry-' + item.id}
                data-todo-entry={item.id}
                data-drop-side={insertion?.id === item.id ? insertion.side : undefined}
                key={item.id}
              >
                {row(item)}
              </div>
            ))
          )}
        </div>
      </div>
    </>
  )
}
