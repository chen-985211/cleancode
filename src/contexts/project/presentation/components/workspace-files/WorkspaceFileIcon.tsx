import { createFileTreeIconResolver, getBuiltInSpriteSheet } from '@pierre/trees'

const fileIcons = createFileTreeIconResolver('complete')
// Only Pierre's bundled SVG symbols go into the sheet. Workspace paths go through the resolver.
const spriteMarkup = { __html: getBuiltInSpriteSheet('complete') }

export function WorkspaceFileIconSprite() {
  return (
    <div
      className="workspace-file-sprite"
      aria-hidden="true"
      dangerouslySetInnerHTML={spriteMarkup}
    />
  )
}

export function WorkspaceFileIcon({ path }: { readonly path: string }) {
  const { name, token, viewBox } = fileIcons.resolveIcon('file-tree-icon-file', path)
  return (
    <svg
      className="workspace-file-icon"
      aria-hidden="true"
      viewBox={viewBox ?? '0 0 16 16'}
      style={{ color: `var(--cc-file-icon-${token ?? 'default'}, var(--cc-pierre-muted))` }}
    >
      <use href={'#' + name} />
    </svg>
  )
}
