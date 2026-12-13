import { useCallback, useLayoutEffect, useRef, useState, type MouseEventHandler } from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import {
  WorkbenchIcon,
  type WorkbenchIconRole
} from '../../../presentation/shared/components/WorkbenchIcons'
import type { Diagram, DiagramNode, DiagramSource } from '../application/CanvasDiagrams'
import { diagramHeadingHeight, type DiagramScene } from '../application/diagramLayout'
import { DiagramDrawing } from './DiagramScene'
import { DiagramPanel, type DiagramViewport } from './DiagramPanel'
import './diagram.css'

interface Recipient {
  readonly id: string
  readonly name: string
  fill(text: string): Promise<void>
}
interface Props {
  diagram: Diagram
  scene: DiagramScene
  selected?: boolean
  navigate: (parentId?: string) => void
  viewport?: DiagramViewport
  recipients: readonly Recipient[]
  openSource: (source: DiagramSource) => boolean
  remove: () => Promise<void>
  revealAgent?: (id: string) => void
}

function Tool({
  icon,
  label,
  onClick,
  disabled
}: {
  icon: Extract<WorkbenchIconRole, `diagram-${string}`>
  label: string
  onClick: MouseEventHandler<HTMLButtonElement>
  disabled?: boolean
}) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled}>
      <WorkbenchIcon role={icon} size={16} />
    </button>
  )
}
function sourceLabel(source: DiagramSource) {
  const { path, symbol } = source
  const { line, endLine } = source.focus ?? source
  return (
    path +
    (line ? ':' + line + (endLine && endLine !== line ? '–' + endLine : '') : '') +
    (symbol ? ' · ' + symbol : '')
  )
}

function Ask({
  diagram,
  item,
  recipients,
  revealAgent,
  close
}: Pick<Props, 'diagram' | 'recipients' | 'revealAgent'> & {
  item: DiagramNode
  close: () => void
}) {
  const { t } = useI18n()
  const [choice, setChoice] = useState(diagram.agentId)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const recipient = recipients.find((r) => r.id === choice)
  const creator = recipients.find((r) => r.id === diagram.agentId)
  const options = creator ? [creator, ...recipients.filter((r) => r !== creator)] : recipients
  const choices = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const container = choices.current
    const focus =
      container?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ??
      container?.querySelector('button') ??
      container?.nextElementSibling
    if (focus instanceof HTMLButtonElement) focus.focus({ preventScroll: true })
  }, [])
  async function fill() {
    if (!recipient || busy) return
    setBusy(true)
    try {
      const text = t('canvas.diagram.prompt', {
        title: diagram.title,
        diagramId: diagram.id,
        label: item.label,
        nodeId: item.id,
        status: t(`canvas.diagram.${item.status ?? 'unknown'}`),
        source: item.source ? ' ' + sourceLabel(item.source) : ''
      })
      await recipient.fill(text)
      close()
      revealAgent?.(recipient.id)
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <>
      <div className="diagram-recipients" ref={choices}>
        <span role="status">
          {failed
            ? t('canvas.diagram.fillFailed')
            : !options.length
              ? t('canvas.diagram.empty')
              : !creator
                ? t('canvas.diagram.offline')
                : t('canvas.diagram.recipient')}
        </span>
        <div
          role="group"
          aria-label={t('canvas.diagram.recipient')}
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
            event.preventDefault()
            event.stopPropagation()
            const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
            buttons[
              (buttons.indexOf(event.target as HTMLButtonElement) +
                (event.key === 'ArrowRight' ? 1 : -1) +
                buttons.length) %
                buttons.length
            ]?.focus()
          }}
        >
          {options.map((r) => (
            <button
              type="button"
              key={r.id}
              title={r.name}
              aria-pressed={choice === r.id}
              disabled={busy}
              onClick={() => {
                setChoice(r.id)
                setFailed(false)
              }}
            >
              <span>{r.name}</span>
              {r === creator && <small>{t('canvas.diagram.author')}</small>}
            </button>
          ))}
        </div>
      </div>
      <button type="button" disabled={busy} onClick={close}>
        {t('canvas.diagram.cancel')}
      </button>
      <button
        type="button"
        className="diagram-primary"
        disabled={busy || !recipient}
        onClick={() => void fill()}
      >
        {t('canvas.diagram.fill')}
      </button>
    </>
  )
}

function Inspector({
  diagram,
  item,
  openSource,
  expand,
  recipients,
  revealAgent,
  close
}: Pick<Props, 'diagram' | 'openSource' | 'recipients' | 'revealAgent'> & {
  item: DiagramNode
  expand: () => void
  close: () => void
}) {
  const { t } = useI18n()
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState(false)
  const count = diagram.nodes.filter((n) => n.parentId === item.id).length
  const source = item.source
  const ask = useRef<HTMLButtonElement>(null)
  function cancel() {
    setAsking(false)
    requestAnimationFrame(() => ask.current?.focus({ preventScroll: true }))
  }
  return (
    <div
      className="diagram-inspector"
      onKeyDown={(event) => {
        if (asking && event.key === 'Escape') {
          event.stopPropagation()
          cancel()
        }
      }}
    >
      {asking ? (
        <Ask
          diagram={diagram}
          item={item}
          recipients={recipients}
          revealAgent={revealAgent}
          close={cancel}
        />
      ) : (
        <>
          <div className="diagram-info">
            <strong title={item.label}>{item.label}</strong>
            {source && (
              <button
                type="button"
                className="diagram-source"
                title={sourceLabel(source)}
                aria-label={t('canvas.diagram.source', { location: sourceLabel(source) })}
                onClick={() => setError(!openSource(source))}
              >
                <span>
                  {sourceLabel({
                    ...source,
                    path: source.path.split('/').at(-1)!,
                    symbol: undefined
                  })}
                </span>
                <WorkbenchIcon role="diagram-source" size={14} />
              </button>
            )}
          </div>
          <div className="diagram-actions">
            {count > 0 && (
              <button type="button" onClick={expand}>
                <WorkbenchIcon role="diagram-expand" size={16} />
                {t('canvas.diagram.detail', { count })}
              </button>
            )}
            <button
              type="button"
              ref={ask}
              className="diagram-primary"
              onClick={() => setAsking(true)}
            >
              <WorkbenchIcon role="diagram-ask" size={16} />
              {t('canvas.diagram.ask')}
            </button>
            <Tool icon="diagram-close" label={t('canvas.diagram.close')} onClick={close} />
          </div>
          {item.note && <div className="diagram-description nowheel">{item.note}</div>}
          {error && <span role="alert">{t('canvas.diagram.openFailed')}</span>}
        </>
      )}
    </div>
  )
}

export function DiagramView({
  diagram,
  scene,
  selected = true,
  viewport,
  remove,
  navigate,
  ...actions
}: Props) {
  const { t } = useI18n()
  const [selectedId, setSelectedId] = useState<string>()
  const [wasSelected, setWasSelected] = useState(selected)
  const [deleteAnchor, setDeleteAnchor] = useState<{ x: number; y: number }>()
  const select = useCallback((id?: string) => {
    setSelectedId(id)
    setDeleteAnchor(undefined)
  }, [])
  const confirm = deleteAnchor !== undefined
  const current = scene.nodes.find((n) => n.item.id === selectedId)
  // The shell can publish a new selection or child view after this local render.
  // Only a real deselection or removal should clear an in-flight selection.
  if (wasSelected !== selected) {
    setWasSelected(selected)
    if (!selected) select()
  }
  if (selectedId && !diagram.nodes.some((n) => n.id === selectedId)) select()
  const root = useRef<HTMLElement>(null)
  const parent = scene.parent
  const pendingView = useRef<{ id?: string; focusId?: string } | null>(null)
  useLayoutEffect(() => {
    const next = pendingView.current
    if (!next || next.id !== parent?.id) return
    pendingView.current = null
    root.current
      ?.querySelector<HTMLButtonElement>(
        next.focusId ? '.diagram-shape[aria-pressed="true"]' : '.diagram-shape'
      )
      ?.focus({ preventScroll: true })
  }, [parent?.id])
  const title = parent ? diagram.title + ' / ' + parent.label : diagram.title
  const dragLabel = t('canvas.diagram.drag', { title })
  const objects = [...scene.nodes, ...scene.groups]
  const left = (scene.size.width - scene.width) / 2 + Math.min(...objects.map((item) => item.x))
  // Return paths occupy the space above the first row on cyclic diagrams.
  const top = scene.offset ? 0 : Math.min(...objects.map((item) => item.y))
  const kind = diagram.kind ?? 'architecture'
  const summary = [
    t(`canvas.diagram.${kind}`),
    t('canvas.diagram.count', { nodes: scene.nodes.length, edges: scene.links.length })
  ].join(' · ')
  function focus(selector: string) {
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true })
    )
  }
  function close() {
    const active = root.current?.querySelector<HTMLButtonElement>(
      '.diagram-shape[aria-pressed="true"]'
    )
    select(undefined)
    active?.focus({ preventScroll: true })
  }
  function changeView(id?: string, focusId?: string) {
    pendingView.current = { id, focusId }
    select(focusId)
    navigate(id)
  }
  function cancelDelete() {
    setDeleteAnchor(undefined)
    focus('.diagram-tools button')
  }
  return (
    <section
      ref={root}
      className="canvas-diagram"
      aria-label={diagram.title}
      aria-description={summary}
      tabIndex={-1}
      style={{ ...scene.size, paddingTop: diagramHeadingHeight }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        if (confirm) cancelDelete()
        else if (current) close()
        else if (parent) changeView(parent.parentId, parent.id)
        else return
        event.stopPropagation()
      }}
    >
      <header
        className="canvas-diagram__header"
        style={{ left, bottom: scene.height - top + 4, maxWidth: scene.size.width - left - 8 }}
      >
        {parent && (
          <div className="nodrag nopan">
            <Tool
              icon="diagram-back"
              label={t('canvas.diagram.back')}
              onClick={() => changeView(parent.parentId, parent.id)}
            />
          </div>
        )}
        <button
          className="canvas-drag-label"
          type="button"
          data-canvas-drag-origin="canvas"
          data-canvas-drag-target={JSON.stringify({ type: 'diagram', diagramId: diagram.id })}
          title={dragLabel}
          aria-label={dragLabel}
          aria-description={t('canvas.diagram.dragHint')}
        >
          {parent ? (
            <>
              <span>{diagram.title}</span>
              <span className="diagram-current-level"> / {parent.label}</span>
            </>
          ) : (
            <span>{title}</span>
          )}
        </button>
        <div className="diagram-tools nodrag nopan">
          <Tool
            icon="diagram-delete"
            disabled={confirm}
            label={t('canvas.diagram.remove')}
            onClick={({ currentTarget }) => {
              const header = currentTarget.closest('header')!
              setDeleteAnchor({
                x: header.offsetLeft + currentTarget.offsetLeft + currentTarget.offsetWidth / 2,
                y: header.offsetTop + header.offsetHeight
              })
              focus('.diagram-confirm button')
            }}
          />
        </div>
      </header>
      <DiagramDrawing
        scene={scene}
        defaultShape={kind === 'flow' ? 'process' : 'service'}
        selectedId={current?.item.id}
        select={select}
      />
      {(confirm || current) && (
        <DiagramPanel
          scene={scene}
          anchor={confirm ? undefined : current}
          deleteAnchor={deleteAnchor}
          viewport={viewport}
        >
          {confirm ? (
            <div className="diagram-confirm" role="alert">
              <strong>{t('canvas.diagram.confirm')}</strong>
              <button type="button" onClick={cancelDelete}>
                {t('canvas.diagram.cancel')}
              </button>
              <button
                type="button"
                className="diagram-delete"
                onClick={() => {
                  setDeleteAnchor(undefined)
                  void remove()
                }}
              >
                {t('canvas.diagram.remove')}
              </button>
            </div>
          ) : (
            current && (
              <Inspector
                {...actions}
                key={current.item.id}
                item={current.item}
                diagram={diagram}
                expand={() => changeView(current.item.id)}
                close={close}
              />
            )
          )}
        </DiagramPanel>
      )}
    </section>
  )
}
