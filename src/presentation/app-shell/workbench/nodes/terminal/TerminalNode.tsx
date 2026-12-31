import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
  type ResizeDragEvent,
  type ResizeParams
} from '@xyflow/react'
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject
} from 'react'

import { TerminalMetadataForm } from '../../../../../contexts/block-graph/presentation/components/TerminalMetadataForm'
import type { TerminalExecutionConfigSnapshot } from '../../../../../contexts/block-graph/application/dto/BlockGraphSnapshot'
import type { TerminalBlockMetadataInput } from '../../../../../contexts/block-graph/presentation/view-models/TerminalDefinitionPresentationTypes'
import { agentApprovalTargetHandleId } from '../agent/agentApprovalHandles'
import {
  TerminalRuntimeActions,
  TerminalWorkflowStatusBadge
} from '../../../../../contexts/run/presentation/components/TerminalRuntimeHeader'
import type { TerminalSessionMenuItemsProps } from '../../../../../contexts/run/presentation/components/TerminalSessionMenuItems'
import { TerminalMoreMenu } from './TerminalMoreMenu'
import { TerminalServiceRuntimeBar } from '../../../../../contexts/run/presentation/components/TerminalServiceRuntimeBar'
import { TerminalCollapsedFeedback } from '../../../../../contexts/run/presentation/components/TerminalCollapsedFeedback'
import { TerminalViewport } from './TerminalViewport'
import { useTerminalBodyMount } from './useTerminalBodyMount'
import { useTerminalLaunchCommandEditing } from './useTerminalLaunchCommandEditing'
import { TooltipLabel } from '../../../../shared/components/Tooltip'
import { WorkbenchNodeResizer } from '../WorkbenchNodeResizer'
import { WorkbenchNodeSelectionVeil } from '../WorkbenchNodeSelectionVeil'
import { terminalNodeMinimumSize } from '../../../types/terminalFlowNode'
import type { TerminalDimensions } from '../../../../../contexts/run/presentation/view-models/TerminalPresentationTypes'
import type { TerminalFlowNode } from '../../../types/terminalFlowNode'
import type { WorkbenchNodeLayoutInput } from '../../../types/workbenchNodeLayout'
import { useI18n } from '../../../../i18n/useI18n'
import { useWorkbenchNodeExitView } from '../useWorkbenchNodeExitView'
import { useWorkbenchObjectMotionPresentation } from '../useWorkbenchObjectMotionPresentation'
import { WorkbenchIcon } from '../../../../shared/components/WorkbenchIcons'
import { useTerminalState } from '../../../../../contexts/run/presentation/view-models/terminalStateStore'
import {
  readWorkbenchCanvasCreationGeometry,
  readWorkbenchCanvasObstructions
} from '../../viewport/workbenchCanvasSafeViewport'
import { TerminalWorkflowDragHandle } from './TerminalWorkflowDragHandle'
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus'
import { MinusIcon } from '@phosphor-icons/react/dist/csr/Minus'

export const TerminalNode = memo(function TerminalNode({ data }: NodeProps<TerminalFlowNode>) {
  const block = data.block
  const updateNodeInternals = useUpdateNodeInternals()
  const isMoving = Boolean(data.objectMotion)
  const wasMovingRef = useRef(isMoving)
  useEffect(() => {
    if (wasMovingRef.current && !isMoving) updateNodeInternals(block.id)
    wasMovingRef.current = isMoving
  }, [block.id, isMoving, updateNodeInternals])
  const isCollapsed = Boolean(block.isCollapsed)
  const isDisclosureLayout =
    Boolean(data.isObjectMotionFrozen) ||
    (data.objectMotion?.kind === 'group-reflow' && Boolean(data.objectMotion.shellRect))
  const isParked = Boolean(data.isParkedInCollapsedGroup && !data.objectMotion)
  const isPresenceExit = data.objectMotion?.kind === 'delete'
  const liveSession = useTerminalState(data.terminalStateStore, block.id, data.session, !isParked)
  const session = useWorkbenchNodeExitView(liveSession, isPresenceExit)
  // Claiming the first run preserves the measurement view. A genuine replacement
  // still resets the viewport's search, paste and focus state as a new session.
  const [viewIdentity, setViewIdentity] = useState({ sessionId: session.sessionId, generation: 0 })
  if (viewIdentity.sessionId !== session.sessionId) {
    setViewIdentity({
      sessionId: session.sessionId,
      generation: viewIdentity.generation + (viewIdentity.sessionId === null ? 0 : 1)
    })
  }
  const isRunning = session.status === 'running'
  const isDisclosureExit = data.objectMotion?.kind === 'group-collapse'
  const isPresenceMotion =
    data.objectMotion?.kind === 'create' || data.objectMotion?.kind === 'delete'
  const isPresencePending = data.objectPresence?.phase === 'pending'
  const isInteractionSuppressed =
    isDisclosureExit ||
    isPresenceExit ||
    isPresencePending ||
    isParked ||
    Boolean(data.isObjectDragPreview)
  const headerRef = useRef<HTMLDivElement>(null)
  const terminalShellRef = useRef<HTMLElement | null>(null)
  const hasExpanded = useTerminalBodyMount(!isCollapsed, isInteractionSuppressed, terminalShellRef)
  const [isEditingMetadata, setIsEditingMetadata] = useState(false)
  const [isSavingMetadata, setIsSavingMetadata] = useState(false)
  const [shouldFocusLaunchCommand, setShouldFocusLaunchCommand] = useState(false)
  const [focusRequestId, setFocusRequestId] = useState(0)
  const [isResizingBlock, setIsResizingBlock] = useState(false)
  const editButtonRef = useRef<HTMLButtonElement>(null)
  const metadataPlacement = useMemo(
    () => ({
      anchorRef: editButtonRef,
      readViewport: readMetadataViewport,
      readViewportObstructions: readWorkbenchCanvasObstructions
    }),
    []
  )
  const metadataFormId = `terminal-metadata-form-${block.id}`
  const hasRequestedAutoStartRef = useRef(false)
  const lastDimensionsRef = useRef<TerminalDimensions | null>(null)
  const {
    className: objectMotionClassName,
    onAnimationEnd: onObjectMotionAnimationEnd,
    style: objectMotionStyle,
    surfaceRef: objectMotionSurfaceRef
  } = useWorkbenchObjectMotionPresentation(
    data.objectMotion,
    data.onObjectMotionComplete,
    data.isObjectMotionFrozen
  )

  const setTerminalShellRef = useCallback(
    (surface: HTMLElement | null) => {
      terminalShellRef.current = surface
      if (!isPresenceMotion) objectMotionSurfaceRef(surface)
    },
    [isPresenceMotion, objectMotionSurfaceRef]
  )

  const terminalNodeClassName = [
    'terminal-node',
    isDisclosureLayout ? 'terminal-node--disclosure-transition' : '',
    isPresenceMotion ? '' : objectMotionClassName,
    isRunning ? 'terminal-node--running' : '',
    data.isSelected ? 'terminal-node--selected' : '',
    data.isContextSelected ? 'terminal-node--context-selected' : '',
    data.isTerminalGroupSelectionMode ? 'terminal-node--group-selection-mode' : '',
    data.isTerminalGroupSelectionMode && data.isSelected
      ? 'terminal-node--group-candidate-selected'
      : '',
    data.isNavigationHighlighted ? 'terminal-node--navigation-highlighted' : ''
  ]
    .filter(Boolean)
    .join(' ')
  const terminalAnchorClassName = [
    'terminal-node-anchor',
    isPresenceMotion ? objectMotionClassName : '',
    isPresencePending ? 'workbench-object-presence--pending' : '',
    isParked ? 'terminal-node-anchor--parked' : '',
    data.isSelected ? 'terminal-node-anchor--selected' : '',
    data.isSelected ? 'terminal-node--selected' : '',
    data.approvalIntent ? 'terminal-node--approval-target' : ''
  ]
    .filter(Boolean)
    .join(' ')

  const handleDimensionsChange = useCallback(
    (dimensions: TerminalDimensions) => {
      lastDimensionsRef.current = dimensions
      if (isInteractionSuppressed || isCollapsed) return

      if (session.status === 'running') {
        data.onResize(block, dimensions)
        return
      }

      if (
        session.status === 'idle' &&
        !session.sessionId &&
        !session.isRecoveryPending &&
        !hasRequestedAutoStartRef.current
      ) {
        hasRequestedAutoStartRef.current = true
        data.onStart(block, dimensions)
      }
    },
    [
      block,
      data,
      isInteractionSuppressed,
      isCollapsed,
      session.isRecoveryPending,
      session.sessionId,
      session.status
    ]
  )

  useEffect(() => {
    if (session.isRecoveryPending) {
      hasRequestedAutoStartRef.current = false
    }
  }, [session.isRecoveryPending])

  useEffect(() => {
    if (isInteractionSuppressed || isCollapsed) return
    if (
      session.status === 'idle' &&
      !session.sessionId &&
      !session.isRecoveryPending &&
      !hasRequestedAutoStartRef.current
    ) {
      const dimensions = lastDimensionsRef.current

      if (!dimensions) {
        return
      }

      hasRequestedAutoStartRef.current = true
      data.onStart(block, dimensions)
    }
  }, [
    block,
    data,
    isInteractionSuppressed,
    isCollapsed,
    session.isRecoveryPending,
    session.sessionId,
    session.status
  ])

  const startEditingMetadata = useCallback(() => {
    setShouldFocusLaunchCommand(false)
    setIsEditingMetadata(true)
  }, [])

  const startEditingLaunchCommand = useCallback(() => {
    setShouldFocusLaunchCommand(true)
    setIsEditingMetadata(true)
  }, [])

  useTerminalLaunchCommandEditing({
    data,
    ready: !isCollapsed && hasExpanded && !isInteractionSuppressed,
    surfaceRef: terminalShellRef,
    onEdit: startEditingLaunchCommand
  })

  const requestTerminalFocus = useCallback(() => {
    setFocusRequestId((currentFocusRequestId) => currentFocusRequestId + 1)
  }, [])

  const actions = useTerminalHeaderActions(data, requestTerminalFocus, startEditingLaunchCommand)

  const resizeTerminalBlock = useCallback(
    (_event: ResizeDragEvent, layout: ResizeParams) => {
      setIsResizingBlock(false)
      void data.onResizeBlock(block, toWorkbenchNodeLayoutInput(layout))
    },
    [block, data]
  )

  const closeMetadata = useCallback(() => {
    setShouldFocusLaunchCommand(false)
    setIsEditingMetadata(false)
    editButtonRef.current?.focus({ preventScroll: true })
  }, [])

  const toggleEditingMetadata = useCallback(() => {
    if (isSavingMetadata) return
    if (isEditingMetadata) closeMetadata()
    else startEditingMetadata()
  }, [closeMetadata, isEditingMetadata, isSavingMetadata, startEditingMetadata])

  const saveMetadata = useCallback(
    async (
      metadata: TerminalBlockMetadataInput,
      executionConfig: TerminalExecutionConfigSnapshot
    ) => {
      setIsSavingMetadata(true)
      try {
        await data.onUpdateDefinition(block, { ...metadata, executionConfig })
        closeMetadata()
      } finally {
        setIsSavingMetadata(false)
      }
    },
    [block, closeMetadata, data]
  )

  return (
    <div
      ref={isPresenceMotion ? objectMotionSurfaceRef : undefined}
      className={terminalAnchorClassName}
      style={isPresenceMotion ? objectMotionStyle : undefined}
      onAnimationEnd={isPresenceMotion ? onObjectMotionAnimationEnd : undefined}
      data-terminal-block-id={block.id}
      data-terminal-auto-start-status={
        session.sessionId
          ? 'succeeded'
          : session.isRecoveryPending
            ? 'idle'
            : (session.autoStartStatus ?? 'idle')
      }
      data-context-selected={data.isContextSelected || undefined}
      data-terminal-parked={data.isParkedInCollapsedGroup || undefined}
      aria-hidden={(isInteractionSuppressed && !data.isObjectDragPreview) || undefined}
      inert={(isInteractionSuppressed && !data.isObjectDragPreview) || undefined}
    >
      {data.workflowDragTerminalIds && !isParked ? (
        <TerminalWorkflowDragHandle data={data} />
      ) : null}
      <WorkbenchNodeResizer
        autoScale={false}
        isVisible={!data.isTerminalGroupSelectionMode && !isCollapsed}
        minWidth={terminalNodeMinimumSize.width}
        minHeight={terminalNodeMinimumSize.height}
        className="terminal-node__resize-handle nodrag"
        onResizeStart={() => setIsResizingBlock(true)}
        onResizeEnd={resizeTerminalBlock}
      />
      <section
        inert={data.isObjectDragPreview || undefined}
        ref={setTerminalShellRef}
        className={`${terminalNodeClassName}${isCollapsed ? ' terminal-node--collapsed' : ''}`}
        style={isPresenceMotion ? undefined : objectMotionStyle}
        onAnimationEnd={isPresenceMotion ? undefined : onObjectMotionAnimationEnd}
      >
        <Handle
          className="terminal-node__handle terminal-node__handle--input"
          type="target"
          position={Position.Left}
        />
        <Handle
          id={agentApprovalTargetHandleId}
          className="agent-approval-intent-handle agent-approval-intent-handle--target"
          type="target"
          position={Position.Left}
          isConnectable={false}
        />
        <div className="terminal-node__content">
          <div
            ref={headerRef}
            className="terminal-node__header"
            onClick={() => data.onSelect?.(block)}
          >
            <TerminalCollapsedFeedback
              visible={isCollapsed && !isParked}
              name={block.name}
              session={session}
              workflowStatus={data.workflowStatus}
              workflowRunId={data.workflowRunId}
              surfaceRef={headerRef}
            />
            <TerminalHeaderControls
              areActionsMounted={hasExpanded}
              isCollapsed={isCollapsed}
              {...actions}
              blockName={block.name}
              blockDescription={block.description}
              canQuickLaunch={block.launchCommand.trim().length > 0}
              editButtonRef={editButtonRef}
              metadataFormId={metadataFormId}
              isEditingMetadata={isEditingMetadata}
              isSavingMetadata={isSavingMetadata}
              isRunning={isRunning}
              isRecoveryPending={Boolean(session.isRecoveryPending)}
              isTerminalGroupSelectionMode={data.isTerminalGroupSelectionMode}
              isSelectedForTerminalGroup={data.isSelected}
              canSelectForTerminalGroup={data.canSelectForTerminalGroup}
              sessionKind={session.sessionKind ?? null}
              retentionPolicy={session.retentionPolicy ?? 'terminate-on-application-exit'}
              workflowStatus={data.workflowStatus}
              isActiveWorkflowRoot={Boolean(data.isActiveWorkflowRoot)}
              isStoppingWorkflow={Boolean(data.isStoppingWorkflow)}
              onToggleEditing={toggleEditingMetadata}
            />
          </div>
          {hasExpanded ? (
            <div
              className="terminal-node__body"
              inert={isCollapsed || undefined}
              aria-hidden={isCollapsed || undefined}
              style={
                isCollapsed || isDisclosureLayout
                  ? {
                      width: block.size.width - 2,
                      height: block.size.height - 48,
                      flex: '0 0 auto'
                    }
                  : undefined
              }
            >
              <TerminalMetadataForm
                open={isEditingMetadata}
                placement={metadataPlacement}
                block={block}
                formId={metadataFormId}
                shouldFocusLaunchCommand={shouldFocusLaunchCommand}
                onSave={saveMetadata}
                onCancel={closeMetadata}
              />
              <TerminalServiceRuntimeBar
                identity={session.runIdentity ?? null}
                endpoint={session.actualEndpoint ?? null}
                portState={session.servicePortState ?? null}
                conflict={session.portConflict ?? null}
                onCopyEndpoint={async (endpoint) => {
                  if (data.onCopyServiceEndpoint) {
                    await data.onCopyServiceEndpoint(endpoint)
                    return
                  }

                  await window.navigator.clipboard?.writeText(endpoint.displayAddress)
                }}
                onOpenEndpoint={(identity) => data.onOpenServiceEndpoint?.(identity)}
                onLocateOwner={(owner) => data.onLocateManagedServiceOwner?.(owner)}
                onEditPortConfiguration={startEditingMetadata}
                onDismissConflict={() => {
                  if (session.runIdentity) data.onDismissPortConflict?.(session.runIdentity)
                }}
              />
              <div className="terminal-frame">
                <TerminalViewport
                  key={viewIdentity.generation}
                  subscribeOutput={data.terminalStateStore?.subscribeOutput}
                  block={block}
                  session={session}
                  focusRequestId={focusRequestId}
                  isResizeSuspended={isResizingBlock || isMoving || isDisclosureLayout}
                  isInputDisabled={
                    session.status !== 'running' || Boolean(session.isRecoveryPending)
                  }
                  onViewIdentityStale={data.onViewIdentityStale}
                  onRestart={actions.onRestart}
                  onDimensionsChange={handleDimensionsChange}
                  onInput={data.onInput}
                  onPaste={data.onPaste}
                />
              </div>
            </div>
          ) : null}
        </div>
        {data.isSelected || data.isContextSelected ? <WorkbenchNodeSelectionVeil /> : null}
        <Handle
          className="terminal-node__handle terminal-node__handle--output"
          type="source"
          position={Position.Right}
        />
      </section>
    </div>
  )
})

function readMetadataViewport() {
  const canvas = document.querySelector<HTMLElement>('.react-flow')
  if (!canvas) return null
  const canvasRect = canvas.getBoundingClientRect()
  if (!canvasRect.width || !canvasRect.height) return null
  const surfaceRect = canvas.closest('.canvas-surface')?.getBoundingClientRect()
  const { safeViewport } = readWorkbenchCanvasCreationGeometry()
  return {
    x: Math.max(canvasRect.left, surfaceRect?.left ?? canvasRect.left) + safeViewport.x,
    y: Math.max(canvasRect.top, surfaceRect?.top ?? canvasRect.top) + safeViewport.y,
    width: safeViewport.width,
    height: safeViewport.height
  }
}

function toWorkbenchNodeLayoutInput(layout: ResizeParams): WorkbenchNodeLayoutInput {
  return {
    position: { x: Math.round(layout.x), y: Math.round(layout.y) },
    size: { width: Math.round(layout.width), height: Math.round(layout.height) }
  }
}

// Motion replaces node data on every retarget. Keep the toolbar stable while
// routing clicks to the position and commands of the latest committed node.
function useTerminalHeaderActions(
  data: TerminalFlowNode['data'],
  requestFocus: () => void,
  editLaunchCommand: () => void
) {
  const latest = useRef(data)
  useLayoutEffect(() => {
    latest.current = data
  }, [data])

  return useMemo(
    () => ({
      onToggleCollapsed: () => {
        const { block, onResizeBlock } = latest.current
        void onResizeBlock(block, {
          position: block.position,
          size: block.size,
          isCollapsed: !block.isCollapsed
        })
      },
      onToggleTerminalGroupCandidate: () =>
        latest.current.onToggleTerminalGroupCandidate(latest.current.block),
      onStop: () => {
        latest.current.onStop(latest.current.block)
        requestFocus()
      },
      onRestart: () => {
        latest.current.onRestart(latest.current.block)
        requestFocus()
      },
      onQuickLaunch: () => {
        const { block, onQuickLaunch } = latest.current
        if (!block.launchCommand.trim()) return editLaunchCommand()
        onQuickLaunch(block)
        requestFocus()
      },
      onToggleRetention: () => latest.current.onToggleRetention?.(latest.current.block),
      onRunFromHere: () => latest.current.onRunFromHere?.(latest.current.block),
      onStopWorkflow: () => latest.current.onStopWorkflow?.(),
      onDelete: () => latest.current.onDelete(latest.current.block)
    }),
    [requestFocus, editLaunchCommand]
  )
}

interface TerminalHeaderProps extends ReturnType<typeof useTerminalHeaderActions> {
  readonly areActionsMounted: boolean
  readonly isCollapsed: boolean
  readonly editButtonRef: RefObject<HTMLButtonElement | null>
  readonly blockName: string
  readonly blockDescription: string
  readonly canQuickLaunch: boolean
  readonly metadataFormId: string
  readonly isEditingMetadata: boolean
  readonly isSavingMetadata: boolean
  readonly isRunning: boolean
  readonly isRecoveryPending: boolean
  readonly isTerminalGroupSelectionMode: boolean
  readonly isSelectedForTerminalGroup: boolean
  readonly canSelectForTerminalGroup: boolean
  readonly sessionKind: TerminalSessionMenuItemsProps['sessionKind']
  readonly retentionPolicy: TerminalSessionMenuItemsProps['retentionPolicy']
  readonly workflowStatus: TerminalFlowNode['data']['workflowStatus']
  readonly isActiveWorkflowRoot: boolean
  readonly isStoppingWorkflow: boolean
  readonly onToggleEditing: () => void
}

const TerminalHeaderControls = memo(function TerminalHeaderControls({
  areActionsMounted,
  isCollapsed,
  onToggleCollapsed,
  editButtonRef,
  blockName,
  blockDescription,
  canQuickLaunch,
  metadataFormId,
  isEditingMetadata,
  isSavingMetadata,
  isRunning,
  isRecoveryPending,
  isTerminalGroupSelectionMode,
  isSelectedForTerminalGroup,
  canSelectForTerminalGroup,
  sessionKind,
  retentionPolicy,
  workflowStatus,
  isActiveWorkflowRoot,
  isStoppingWorkflow,
  onToggleTerminalGroupCandidate,
  onToggleEditing,
  onStop,
  onQuickLaunch,
  onRestart,
  onToggleRetention,
  onRunFromHere,
  onStopWorkflow,
  onDelete
}: TerminalHeaderProps) {
  const { t } = useI18n()
  const editActionLabel = t(
    isEditingMetadata ? 'terminal.action.cancelEdit' : 'terminal.action.edit'
  )
  const terminalGroupSelectionLabel = isSelectedForTerminalGroup
    ? t('terminal.action.selected')
    : t('terminal.action.select')
  return (
    <>
      {!isCollapsed ? (
        <span className="terminal-node__icon">
          <WorkbenchIcon size={19} data-icon="terminal-node" role="terminal" />
        </span>
      ) : null}
      {isTerminalGroupSelectionMode ? (
        <TooltipLabel content={terminalGroupSelectionLabel}>
          <button
            className={[
              'terminal-node__group-select nodrag',
              isSelectedForTerminalGroup ? 'terminal-node__group-select--selected' : ''
            ]
              .filter(Boolean)
              .join(' ')}
            type="button"
            aria-pressed={isSelectedForTerminalGroup}
            aria-label={t('terminal.namedAction', {
              blockName,
              action: terminalGroupSelectionLabel
            })}
            disabled={!canSelectForTerminalGroup}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              onToggleTerminalGroupCandidate()
            }}
          >
            <WorkbenchIcon
              role={isSelectedForTerminalGroup ? 'confirm' : 'group-add'}
              size={isSelectedForTerminalGroup ? 16 : 15}
            />
          </button>
        </TooltipLabel>
      ) : null}
      <div className="terminal-node__title">
        <strong>{blockName}</strong>
        <div className="terminal-node__meta">
          <span className="terminal-node__description">{blockDescription}</span>
          <TerminalWorkflowStatusBadge status={workflowStatus} />
        </div>
      </div>
      <div
        className="terminal-node__actions nodrag"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        {!isCollapsed && areActionsMounted ? (
          <>
            <TerminalRuntimeActions
              terminalName={blockName}
              canQuickLaunch={canQuickLaunch}
              isRecoveryPending={isRecoveryPending}
              isActiveWorkflowRoot={isActiveWorkflowRoot}
              isStoppingWorkflow={isStoppingWorkflow}
              onRunFromHere={onRunFromHere}
              onStopWorkflow={onStopWorkflow}
              onQuickLaunch={onQuickLaunch}
            />
            <TooltipLabel content={editActionLabel}>
              <button
                className={[
                  'terminal-node__action',
                  'terminal-node__action--edit',
                  isEditingMetadata ? 'terminal-node__action--active' : ''
                ]
                  .filter(Boolean)
                  .join(' ')}
                type="button"
                aria-label={t('terminal.namedAction', {
                  blockName,
                  action: editActionLabel
                })}
                ref={editButtonRef}
                aria-controls={metadataFormId}
                aria-expanded={isEditingMetadata}
                aria-pressed={isEditingMetadata}
                aria-disabled={isSavingMetadata || undefined}
                onClick={onToggleEditing}
              >
                <WorkbenchIcon size={15} data-icon="terminal-edit" role="edit" />
              </button>
            </TooltipLabel>
            <TerminalMoreMenu
              terminalName={blockName}
              isRunning={isRunning}
              isRecoveryPending={isRecoveryPending}
              sessionKind={sessionKind}
              retentionPolicy={retentionPolicy}
              onStop={onStop}
              onToggleRetention={onToggleRetention}
              onRestart={onRestart}
              onDelete={onDelete}
            />
            <span className="terminal-node__action-divider" aria-hidden="true" />
          </>
        ) : null}
        <TooltipLabel
          content={t(isCollapsed ? 'terminal.action.expand' : 'terminal.action.collapse')}
        >
          <button
            className="terminal-node__action terminal-node__disclosure"
            type="button"
            aria-label={t('terminal.namedAction', {
              blockName,
              action: t(isCollapsed ? 'terminal.action.expand' : 'terminal.action.collapse')
            })}
            aria-expanded={!isCollapsed}
            onClick={onToggleCollapsed}
          >
            {isCollapsed ? (
              <PlusIcon size={16} aria-hidden="true" />
            ) : (
              <MinusIcon size={16} aria-hidden="true" />
            )}
          </button>
        </TooltipLabel>
      </div>
    </>
  )
})
