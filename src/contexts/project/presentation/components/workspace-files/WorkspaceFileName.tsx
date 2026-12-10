import { workspaceFileParentPath } from '../../../application/dto/WorkspaceFiles'

export function WorkspaceFileName({
  path,
  showDirectory
}: {
  readonly path: string
  readonly showDirectory: boolean
}) {
  const directory = showDirectory && workspaceFileParentPath(path)
  return (
    <>
      <span className="workspace-file-row__name">{path.split('/').at(-1)}</span>
      {directory && <span className="workspace-file-row__directory">{directory}</span>}
    </>
  )
}
