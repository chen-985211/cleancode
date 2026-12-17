import { useLayoutEffect, type RefObject } from 'react'
import { layoutDiagram } from '../../../contexts/canvas-diagram/application/diagramLayout'
import type { Diagram } from '../../../contexts/canvas-diagram/application/CanvasDiagrams'
import type { WorkspaceFilesTarget } from '../../../contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import { createCanvasObjectIdentity } from '../../../shared-kernel/domain/value-objects/CanvasObjectIdentity'
import { useI18n } from '../../i18n/useI18n'
import type { AppNotificationController } from '../../shared/notifications/appNotifications'
import type { WorkbenchSnapshot } from '../types/workbenchSnapshot'
import type { CanvasDiagramFlowNode } from '../types/canvasDiagramFlowNode'
import {
  clearWorkbenchNodeSource,
  refreshWorkbenchNodeSource
} from '../projections/refreshWorkbenchNodeSource'
import { toAgentFlowNodeId } from '../projections/agentConsoleFlowNode'
import type { WorkbenchNodeStore } from './nodes/workbenchNodeStore'
import type { WorkbenchCanvasProps } from './workbenchCanvasProps'
import { readWorkbenchCanvasCreationGeometry } from './viewport/workbenchCanvasSafeViewport'
import { revealCreatedWorkbenchNode } from './creation/revealCreatedWorkbenchNode'
import { revealNavigatedWorkbenchNode } from './viewport/workbenchNavigationFocus'
import { resolveWorkbenchNodeSize } from './viewport/workbenchNodeFocusViewport'

interface Props {
  workbench: WorkbenchSnapshot | null
  notifications: AppNotificationController
  nodeStore: WorkbenchNodeStore
  instanceRef: WorkbenchCanvasProps['reactFlowInstanceRef']
  fileTarget: RefObject<WorkspaceFilesTarget | null>
}
export function WorkbenchCanvasDiagrams({
  workbench,
  notifications,
  nodeStore,
  instanceRef,
  fileTarget
}: Props) {
  const { t } = useI18n()
  const projectDirectory = workbench?.project.directory
  const projectId = workbench?.project.id
  const workspaceId = workbench?.graph.workspaceId
  useLayoutEffect(() => {
    const api = window.cleancode?.canvasDiagrams
    if (!projectId || !workspaceId || !api) return
    const scope = { projectId, workspaceId }
    let active = true
    let epoch = 0
    let created: string | undefined
    const pending = new Map<string, symbol>()
    const removing = new Set<string>()
    const reveal = (id: string) => {
      const node = nodeStore
        .getNodes()
        .find((candidate) => candidate.type === 'diagram' && candidate.id === id)
      const reactFlowInstance = instanceRef.current
      if (!node || !reactFlowInstance) return
      void revealCreatedWorkbenchNode({
        ...readWorkbenchCanvasCreationGeometry(),
        nodePosition: node.position,
        nodeSize: resolveWorkbenchNodeSize(node),
        oversized: 'center-at-minimum',
        reactFlowInstance
      })
    }
    const project = (
      diagram: Diagram,
      parentId?: string,
      previous?: Diagram
    ): CanvasDiagramFlowNode => {
      const scene = layoutDiagram(diagram, parentId)
      const { id } = diagram
      const target = { ...scope, id }
      return {
        id,
        type: 'diagram',
        position: diagram.position,
        ...scene.size,
        style: { pointerEvents: 'none' },
        selectable: false,
        focusable: false,
        connectable: false,
        draggable: false,
        data: {
          diagram,
          previous,
          readSource:
            projectDirectory && window.cleancode?.workspaceFiles
              ? async (path) => {
                  if (!active) throw new Error('Workspace no longer active')
                  const file = await window.cleancode!.workspaceFiles!.read({
                    projectDirectory,
                    workspaceId,
                    path
                  })
                  if (!active || file.kind !== 'text') throw new Error('Source unavailable')
                  return file.text
                }
              : undefined,
          scene,
          navigate(parentId) {
            if (!active) return
            nodeStore.setNodes((nodes) =>
              nodes.map((node) => {
                if (node.type !== 'diagram' || node.id !== id) return node
                const next = layoutDiagram(node.data.diagram, parentId)
                return { ...node, ...next.size, data: { ...node.data, scene: next } }
              })
            )
            reveal(id)
          },
          identity: createCanvasObjectIdentity({ ...scope, objectKind: 'diagram', objectId: id }),
          async move(position) {
            if (!active) return
            const request = Symbol()
            pending.set(id, request)
            try {
              await api.move({ ...target, position })
            } catch (error) {
              if (active && pending.get(id) === request) {
                pending.delete(id)
                notifications.notify({ kind: 'error', title: t('canvas.diagram.moveFailed') })
                await refresh()
              }
              throw error
            } finally {
              if (pending.get(id) === request) pending.delete(id)
            }
          },
          async remove() {
            if (!active || removing.has(id)) return
            removing.add(id)
            try {
              await api.remove(target)
            } catch {
              if (active)
                notifications.notify({ kind: 'error', title: t('canvas.diagram.removeFailed') })
            } finally {
              removing.delete(id)
            }
          },
          openSource(source) {
            if (!active || !fileTarget.current) return false
            fileTarget.current.open(source)
            return true
          },
          revealAgent(agentId) {
            if (!active) return
            const node = nodeStore
              .getNodes()
              .find((n) => n.type === 'agentConsole' && n.id === toAgentFlowNodeId(agentId))
            if (!node) return
            nodeStore.selection.select(node)
            const instance = instanceRef.current
            if (instance)
              void revealNavigatedWorkbenchNode({
                instance,
                bounds: { ...node.position, ...resolveWorkbenchNodeSize(node) }
              })
          }
        }
      }
    }
    const refresh = async () => {
      const request = ++epoch
      try {
        const { diagrams, unreadableIds, previous: history } = await api.restore(scope)
        if (!active || request !== epoch) return
        if (unreadableIds.length)
          notifications.notify({
            kind: 'warning',
            title: t('canvas.diagram.partialRestore', { count: unreadableIds.length })
          })
        nodeStore.setNodes((current) =>
          refreshWorkbenchNodeSource(
            current,
            scope,
            'canvas-diagrams',
            (previous) => {
              const views = new Map(
                previous.map((n) => [
                  n.id,
                  n.type === 'diagram' ? n.data.scene.parent?.id : undefined
                ])
              )
              return diagrams.map((d) =>
                project(
                  d,
                  views.get(d.id),
                  history?.find((p) => p.id === d.id)
                )
              )
            },
            { protectedNodeIds: new Set(pending.keys()) }
          )
        )
        if (!created) return
        const node = nodeStore.getNodes().find((n) => n.type === 'diagram' && n.id === created)
        created = undefined
        if (!node) return
        nodeStore.selection.select(node)
        reveal(node.id)
      } catch {
        if (active && request === epoch)
          notifications.notify({ kind: 'error', title: t('canvas.diagram.restoreFailed') })
      }
    }
    const off = api.onChanged((event) => {
      if (event.projectId !== projectId || event.workspaceId !== workspaceId || !active) return
      created = event.createdId ?? created
      void refresh()
    })
    void refresh()
    return () => {
      active = false
      off()
      nodeStore.setNodes((nodes) => clearWorkbenchNodeSource(nodes, scope, 'canvas-diagrams'))
    }
  }, [
    projectDirectory,
    projectId,
    workspaceId,
    notifications,
    nodeStore,
    instanceRef,
    fileTarget,
    t
  ])
  return null
}
