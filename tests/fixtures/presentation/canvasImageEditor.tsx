import '@xyflow/react/dist/style.css'
import { ReactFlow } from '@xyflow/react'
import { createRoot } from 'react-dom/client'
import { useState, type CSSProperties } from 'react'
import type {
  CanvasImage,
  ImageEdit
} from '../../../src/contexts/canvas-image/application/CanvasImages'
import { canvasImageDisplaySize } from '../../../src/contexts/canvas-image/presentation/canvasImageInteraction'
import { ImageNode } from '../../../src/presentation/app-shell/workbench/nodes/image/ImageNode'
import type { CanvasImageFlowNode } from '../../../src/presentation/app-shell/types/canvasImageFlowNode'
import '../../../src/platform/renderer-bootstrap/renderer.css'
import '../../../src/presentation/app-shell/shell/AppShell.css'
import '../../../src/contexts/canvas-image/presentation/canvas-images.css'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { useThemePreference } from '../../../src/presentation/app-shell/app-features/settings/useThemePreference'

const canvas = document.createElement('canvas')
canvas.width = 640
canvas.height = 340
const ctx = canvas.getContext('2d')!
ctx.fillStyle = 'lightslategray'
ctx.fillRect(0, 0, canvas.width, canvas.height)
ctx.fillStyle = 'cadetblue'
ctx.fillRect(0, 0, canvas.width / 2, canvas.height)
const png = canvas.toDataURL()
const read = async () => png
const nodeTypes = { image: ImageNode }
const atEdge = new URLSearchParams(location.search).has('edge')
const sidebarWidth = atEdge ? 96 : 0
const initial: CanvasImage = {
  id: 'sample',
  width: canvas.width,
  height: canvas.height,
  scale: 0.5,
  position: atEdge ? { x: -16, y: 3 } : { x: 65, y: 145 },
  revision: 0,
  edit: {
    crop: atEdge
      ? { x: 120, y: 60, width: 60, height: 100 }
      : { x: 0, y: 0, width: canvas.width, height: canvas.height },
    strokes: new URLSearchParams(location.search).has('near-capacity')
      ? [{ width: 1, points: Array.from({ length: 199998 }, () => ({ x: 0, y: 0 })) }]
      : []
  }
}
declare global {
  interface Window {
    canvasImageSaveAttempts: ImageEdit[]
    publishCanvasImageEdit?: () => void
  }
}
window.canvasImageSaveAttempts = []
// eslint-disable-next-line react-refresh/only-export-components
function Fixture() {
  useThemePreference()
  const [image, setImage] = useState(initial)
  const [selected, setSelected] = useState(false)
  const node: CanvasImageFlowNode = {
    id: 'image:sample',
    type: 'image',
    position: image.position,
    selected,
    selectable: false,
    dragHandle: '.canvas-image-object',
    ...canvasImageDisplaySize(image),
    data: {
      identity: {
        projectId: 'project',
        workspaceId: 'workspace',
        objectKind: 'image',
        objectId: image.id
      },
      image,
      read,
      edit: async (revision, edit) => {
        window.canvasImageSaveAttempts.push(edit)
        const publish = () => setImage({ ...image, edit, revision: revision + 1 })
        if (new URLSearchParams(location.search).has('defer-refresh')) {
          window.publishCanvasImageEdit = publish
          return
        }
        if (window.canvasImageSaveAttempts.length === 1) throw new Error('Write failed')
        publish()
      },
      move: async () => {},
      remove: async () => {}
    }
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'var(--cc-canvas)' }}>
      <div
        className="workbench-canvas__spatial-motion-surface"
        data-project-sidebar-motion-state={atEdge ? 'expanded' : 'collapsed'}
        style={{ '--cc-sidebar-expanded-width': sidebarWidth + 'px' } as CSSProperties}
      >
        <ReactFlow
          nodes={[node]}
          nodeTypes={nodeTypes}
          onNodeClick={() => setSelected(true)}
          onPaneClick={() => setSelected(false)}
          defaultViewport={{ x: 0, y: 0, zoom: atEdge ? 1.52 : 1 }}
          zoomOnDoubleClick={false}
          proOptions={{ hideAttribution: true }}
        />
      </div>
      {atEdge && (
        <aside
          style={{
            position: 'absolute',
            inset: '0 auto 0 0',
            width: sidebarWidth,
            background: 'var(--cc-surface-subtle)'
          }}
        />
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <I18nProvider initialLocale="en">
    <Fixture />
  </I18nProvider>
)
