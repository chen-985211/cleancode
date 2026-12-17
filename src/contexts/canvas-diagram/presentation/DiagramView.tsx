import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type MouseEventHandler
} from 'react'
import { useI18n } from '../../../presentation/i18n/useI18n'
import {
  WorkbenchIcon,
  type WorkbenchIconRole
} from '../../../presentation/shared/components/WorkbenchIcons'
import type { Diagram, DiagramNode, DiagramSource } from '../application/CanvasDiagrams'
import { diagramHeadingHeight, type DiagramScene } from '../application/diagramLayout'
import { traceDiagram, type Trace } from '../application/diagramTrace'
import { DiagramStory } from './DiagramStory'
import { DiagramTools, type Appearance } from './DiagramTools'
import { DiagramDrawing } from './DiagramScene'
import { DiagramPanel, type DiagramViewport } from './DiagramPanel'
import './diagram.css'
import './notation.css'
import './diagramPalette.css'

interface Recipient {
  readonly id: string
  readonly name: string
  fill(text: string): Promise<void>
}
interface Props {
  previous?: Diagram
  readSource?: (path: string) => Promise<string>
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
  close,
  trace,
  setTrace,
  pathLength
}: Pick<Props, 'diagram' | 'openSource' | 'recipients' | 'revealAgent'> & {
  item: DiagramNode
  trace?: Trace
  setTrace: (t?: Trace) => void
  pathLength: number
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
          <div className="diagram-trace">
            {(['upstream', 'downstream', 'path'] as const).map((mode) => (
              <button
                type="button"
                key={mode}
                aria-pressed={mode === trace?.mode}
                onClick={() => setTrace(mode === trace?.mode ? undefined : { mode })}
              >
                {t(`canvas.diagram.${mode}`)}
              </button>
            ))}
            {trace && (
              <span role="status">
                {trace.mode === 'path' && trace.target && (
                  <span>→ {diagram.nodes.find((n) => n.id === trace.target)?.label} · </span>
                )}
                {trace.mode === 'path' && !trace.target
                  ? t('canvas.diagram.chooseEnd')
                  : trace.mode === 'path' && !pathLength
                    ? t('canvas.diagram.noPath')
                    : t('canvas.diagram.steps', { count: pathLength })}
              </span>
            )}
          </div>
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
  previous,
  readSource,
  viewport,
  remove,
  navigate,
  ...actions
}: Props) {
  const { t } = useI18n()
  const [selectedId, setSelectedId] = useState<string>()
  const [wasSelected, setWasSelected] = useState(selected)
  const [deleteAnchor, setDeleteAnchor] = useState<{ x: number; y: number }>()
  // Consecutive messages can share a target. A one-step replay even shares
  // the index, so key the icon by the playback cue, not the node or index.
  const [playback, step] = useReducer(
    (current: { index: number; cue: number } | undefined, index: number | undefined) =>
      index === undefined ? undefined : { index, cue: (current?.cue ?? 0) + 1 },
    undefined
  )
  const story = playback?.index
  const [trace, setTrace] = useState<Trace>()
  const [tools, setTools] = useState(false)
  const [appearance, setAppearance] = useState<Appearance>({ preset: 'classic' })
  const [viewKey, setViewKey] = useState('')
  const key = diagram.id + ':' + diagram.revision + ':' + (scene.parent?.id ?? '')
  if (viewKey !== key) {
    setViewKey(key)
    if (viewKey) {
      step(undefined)
      setTrace(undefined)
      setTools(false)
      setAppearance({ preset: appearance.preset })
    }
  }
  const select = useCallback((id?: string) => {
    step(undefined)
    setTrace(undefined)
    setTools(false)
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
  function endStory() {
    step(undefined)
    dismissTools()
  }
  // Panning and zooming reposition the panels without changing the drawing.
  const { tracing, activeStory } = useMemo(() => {
    if (playback) {
      const edge = scene.links[playback.index]?.edge
      const id = edge?.to ?? scene.nodes[playback.index]?.item.id
      if (id)
        return {
          activeStory: { id, cue: playback.cue },
          tracing: {
            ids: new Set(edge ? [edge.from, id] : [id]),
            edges: new Set(edge ? [edge] : [])
          }
        }
    }
    return {
      tracing:
        current && trace ? traceDiagram(scene, current.item.id, trace, appearance.only) : undefined
    }
  }, [scene, playback, current, trace, appearance.only])
  const picking = trace?.mode === 'path' && !trace.target
  const selectNode = useCallback(
    (id?: string) => {
      if (picking && id) setTrace({ mode: 'path', target: id })
      else select(id)
    },
    [picking, select]
  )
  function dismissTools() {
    setTools(false)
    root.current
      ?.querySelector<HTMLButtonElement>('.diagram-options-trigger')
      ?.focus({ preventScroll: true })
  }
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
  const top = scene.offset
    ? 0
    : Math.min(
        ...objects.map((item) => item.y),
        ...scene.links
          .filter((link) => link.edge.label || link.edge.status === 'proposed')
          .map((link) => link.y - 12)
      )
  const kind = scene.kind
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
    focus('.diagram-tools button:last-child')
  }
  return (
    <section
      ref={root}
      className="canvas-diagram"
      data-preset={appearance.preset}
      aria-label={diagram.title}
      aria-description={summary}
      tabIndex={-1}
      style={{ ...scene.size, paddingTop: diagramHeadingHeight }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        if (story !== undefined) endStory()
        else if (tools) dismissTools()
        else if (confirm) cancelDelete()
        else if (trace) {
          setTrace(undefined)
          focus('.diagram-shape[aria-pressed="true"]')
        } else if (current) close()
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
          <button
            type="button"
            className="diagram-options-trigger"
            disabled={confirm}
            aria-expanded={tools}
            title={t('canvas.diagram.tools')}
            aria-label={t('canvas.diagram.tools')}
            onClick={() => {
              if (tools) {
                dismissTools()
                return
              }
              select()
              setTools(true)
              focus('.diagram-options button')
            }}
          >
            <WorkbenchIcon role="more" size={18} />
          </button>
          <Tool
            icon="diagram-delete"
            disabled={confirm}
            label={t('canvas.diagram.remove')}
            onClick={({ currentTarget }) => {
              const header = currentTarget.closest('header')!
              step(undefined)
              setTools(false)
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
        selectedId={current?.item.id}
        only={appearance.only}
        tracing={tracing}
        story={activeStory}
        picking={picking}
        select={selectNode}
      />
      {tools && (
        <DiagramPanel scene={scene} viewport={viewport} toolsLeft={left}>
          <DiagramTools
            diagram={diagram}
            previous={previous}
            readSource={readSource}
            play={() => {
              setAppearance({ preset: appearance.preset })
              setTools(false)
              step(0)
              focus('.diagram-story button:nth-child(2)')
            }}
            scene={scene}
            title={title}
            root={root}
            appearance={appearance}
            change={setAppearance}
            close={dismissTools}
          />
        </DiagramPanel>
      )}
      {story !== undefined && (
        <DiagramPanel
          scene={scene}
          viewport={viewport}
          anchor={scene.nodes.find((n) => n.item.id === activeStory?.id)}
        >
          <DiagramStory scene={scene} index={story} step={step} end={endStory} />
        </DiagramPanel>
      )}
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
                trace={trace}
                setTrace={(next) => {
                  setTrace(next)
                  if (next?.mode === 'path') focus('.diagram-shape[aria-pressed="true"]')
                }}
                pathLength={tracing?.edges.size ?? 0}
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
