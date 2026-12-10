import { useCallback, useState } from 'react'
import { workspaceFileParentPath } from '../../../application/dto/WorkspaceFiles'

export function useExpandedDirectories(initiallyExpanded: boolean) {
  const [directories, setDirectories] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const rememberExpanded = useCallback((path: string) => {
    setDirectories((current) => (current.has(path) ? current : new Map(current).set(path, true)))
  }, [])
  function folderState(first: string, last: string) {
    const paths = [first]
    for (let path = last; path.length > first.length; path = workspaceFileParentPath(path)) {
      paths.push(path)
    }
    const expanded =
      (directories.get(first) ?? initiallyExpanded) &&
      paths.every((path) => directories.get(path) !== false)
    const onToggle = () => {
      setDirectories((current) => {
        const next = new Map(current)
        if (expanded) next.set(first, false)
        else {
          for (const path of paths) next.set(path, true)
        }
        return next
      })
    }
    return { expanded, onToggle }
  }
  return {
    folderState,
    wasVisited: (path: string) => directories.has(path),
    rememberExpanded
  }
}
