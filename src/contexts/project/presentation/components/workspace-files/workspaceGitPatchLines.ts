export interface PatchLine {
  readonly change: 'context' | 'delete' | 'add'
  readonly number: number
  readonly text: string
  readonly parentMarkers?: string
  noNewline?: boolean
}

export function workspaceGitPatchLines(patch: string) {
  const lines: PatchLine[] = []
  let parents: number[] = []
  let after = 0
  for (const row of patch.split('\n')) {
    if (row.startsWith('diff --')) parents = []
    const header = /^(@{2,}) ((?:-\d+(?:,\d+)? )+)\+(\d+)(?:,\d+)? \1(?: |$)/.exec(row)
    if (header) {
      parents = Array.from(header[2].matchAll(/-(\d+)/g), (range) => Number(range[1]))
      after = Number(header[3])
      continue
    }
    if (!parents.length) continue
    if (row.startsWith('\\')) {
      const last = lines.at(-1)
      if (last) last.noNewline = true
      continue
    }
    // A combined diff reserves one column per parent. A deleted line occurs only in
    // parents marked "-", while a result line also occurs in parents marked " ".
    const prefix = row.slice(0, parents.length)
    if (prefix.length !== parents.length || /[^ +-]/.test(prefix)) continue
    const removed = prefix.indexOf('-')
    lines.push({
      change: removed >= 0 ? 'delete' : prefix.includes('+') ? 'add' : 'context',
      number: removed >= 0 ? parents[removed] : after,
      text: row.slice(parents.length).replace(/\r$/, ''),
      parentMarkers: parents.length > 1 ? prefix : undefined
    })
    if (removed < 0) after++
    for (let i = 0; i < parents.length; i++) {
      if (prefix[i] === (removed < 0 ? ' ' : '-')) parents[i]++
    }
  }
  return lines
}
