import { memo, useContext, useEffect, useMemo, useRef, useState } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  isWorkspaceFilePath,
  isWorkspacePathAtOrBelow,
  workspaceFileParentPath,
  type WorkspaceFileChangeListener,
  type WorkspaceFilePreview,
  type WorkspaceFilesApi,
  type WorkspaceFileTarget
} from '../../../application/dto/WorkspaceFiles'
import { WorkspaceMediaView } from './WorkspaceMediaView'
import { WorkspaceFileUpdateListeners } from './useWorkspaceFileUpdates'
import HighlightedSource from './HighlightedSource'

function linkedPath(document: string, href?: string) {
  if (!href) return
  let path: string
  try {
    path = decodeURIComponent(href.split(/[?#]/, 1)[0])
  } catch {
    return
  }
  if (!path || /^(?:[a-z][a-z\d+.-]*:|\/)|\\/i.test(path)) return
  const parts = workspaceFileParentPath(document).split('/').filter(Boolean)
  for (const part of path.split('/')) {
    if (part === '..') {
      if (!parts.pop()) return
    } else if (part && part !== '.') parts.push(part)
  }
  const result = parts.join('/')
  return isWorkspaceFilePath(result) ? result : undefined
}

interface LinkedImageProps {
  readonly api: WorkspaceFilesApi
  readonly target: WorkspaceFileTarget
  readonly path: string
  readonly alt: string
}

function VisibleLinkedImage({ api, target, path, alt }: LinkedImageProps) {
  const [image, setImage] = useState<WorkspaceFilePreview | null>(null)
  const listeners = useContext(WorkspaceFileUpdateListeners)
  useEffect(() => {
    let generation = 0
    const load = () => {
      const current = ++generation
      void api.read({ ...target, path }).then(
        (file) => {
          if (generation === current)
            setImage((previous) =>
              previous?.kind === 'media' &&
              file.kind === 'media' &&
              previous.revision === file.revision
                ? previous
                : file
            )
        },
        () => {
          if (generation === current) setImage(null)
        }
      )
    }
    const changed: WorkspaceFileChangeListener = (changes) => {
      if (!changes || changes.some((change) => isWorkspacePathAtOrBelow(path, change.path))) load()
    }
    listeners?.add(changed)
    load()
    return () => {
      generation++
      listeners?.delete(changed)
    }
  }, [api, target, path, listeners])
  const asset =
    image?.kind === 'media' && image.mimeType !== 'application/pdf'
      ? { content: image.bytes, mimeType: image.mimeType }
      : image?.kind === 'text' && /\.svg$/i.test(path)
        ? { content: image.text, mimeType: 'image/svg+xml' as const }
        : undefined
  return asset ? <WorkspaceMediaView {...asset} label={alt} inline /> : alt
}

function LinkedImage(props: LinkedImageProps) {
  const host = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: '240px'
    })
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [])
  return (
    <span
      className="workspace-file-linked-image"
      ref={host}
      onLoadCapture={(event) => {
        const img = event.target
        if (img instanceof HTMLImageElement && img.naturalWidth && img.naturalHeight) {
          // Preserve the document's scroll position when an off-screen image releases its bytes.
          event.currentTarget.style.width = img.naturalWidth + 'px'
          event.currentTarget.style.aspectRatio = img.naturalWidth + ' / ' + img.naturalHeight
        }
      }}
    >
      {visible ? <VisibleLinkedImage {...props} /> : props.alt}
    </span>
  )
}

export default memo(function WorkspaceMarkdown({
  text,
  target,
  api,
  onOpenFile
}: {
  readonly text: string
  readonly target: WorkspaceFileTarget
  readonly api: WorkspaceFilesApi
  readonly onOpenFile: (path: string) => void
}) {
  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        if (href && /^https?:\/\//i.test(href))
          return (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          )
        const path = linkedPath(target.path, href)
        if (!path) return <span>{children}</span>
        return (
          <a
            href={href}
            onClick={(event) => {
              event.preventDefault()
              onOpenFile(path)
            }}
          >
            {children}
          </a>
        )
      },
      img: ({ src, alt }) => {
        const path = linkedPath(target.path, typeof src === 'string' ? src : undefined)
        return path ? (
          <LinkedImage key={path} api={api} target={target} path={path} alt={alt ?? path} />
        ) : (
          <>{alt}</>
        )
      },
      pre: ({ children, node }) => {
        const block = node?.children[0]
        if (block?.type === 'element' && block.tagName === 'code') {
          const language = block.properties.className
          const token =
            Array.isArray(language) &&
            language.find((item) => typeof item === 'string' && item.startsWith('language-'))
          const source = block.children[0]
          if (typeof token === 'string' && source?.type === 'text' && source.value.length <= 65536)
            return (
              <HighlightedSource
                path={'snippet.' + token.slice(9)}
                text={source.value.replace(/\n$/, '')}
              />
            )
        }
        return <pre>{children}</pre>
      }
    }),
    [target, api, onOpenFile]
  )
  return (
    <article className="workspace-file-markdown">
      <Markdown remarkPlugins={[remarkGfm]} skipHtml components={components}>
        {text}
      </Markdown>
    </article>
  )
})
