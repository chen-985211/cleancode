import { realpath } from 'node:fs/promises'
import {
  isWorkspaceFilePath,
  workspaceFilePreviewLimitKiB,
  type WorkspaceFilePreview
} from '../../application/dto/WorkspaceFiles'
import {
  isWorkspaceGitStatus,
  type WorkspaceGitChange,
  type WorkspaceGitCommit,
  type WorkspaceGitDiff,
  type WorkspaceGitOverview,
  type WorkspaceGitSelection
} from '../../application/dto/WorkspaceGit'
import type { WorkspaceGitPort } from '../../application/ports/WorkspaceGitPort'
import { createProjectError } from '../../application/errors/ProjectErrors'
import { isConfirmedNonRepositoryError, readGitBlob, runGit } from './GitProcess'
import {
  classifyWorkspaceFile,
  readWorkspaceFile,
  unavailable as fileUnavailable
} from './WorkspaceFileContents'

const pageSize = 50
const previewBytes = workspaceFilePreviewLimitKiB * 1024
const hasDiffContent = /^(?:@@|Binary files )/m
const diffOptions = [
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--find-renames',
  '--relative',
  '--submodule=short'
]
const showCommit = [
  'show',
  '--format=',
  '--no-notes',
  '--no-show-signature',
  '--root',
  '--diff-merges=first-parent'
]

function git(directory: string, args: string[]) {
  return runGit(directory, ['--no-optional-locks', '--literal-pathspecs', ...args])
}

function unavailable(): never {
  throw createProjectError('WORKSPACE_GIT_UNAVAILABLE', 'Could not read the requested Git changes.')
}

function wholeFilePatch(preview: WorkspaceFilePreview, added: boolean): WorkspaceGitDiff {
  if (preview.kind !== 'text')
    return { kind: preview.kind === 'too-large' ? 'too-large' : 'binary' }
  if (!preview.text) return { kind: 'patch', text: '' }
  const lines = preview.text.split('\n')
  const newline = lines.at(-1) === ''
  if (newline) lines.pop()
  const range = '1,' + lines.length
  const prefix = added ? '+' : ' '
  const patch = [
    '@@ -' + (added ? '0,0' : range) + ' +' + range + ' @@',
    ...lines.map((line) => prefix + line)
  ]
  if (!newline) patch.push('\\ No newline at end of file')
  return { kind: 'patch', text: patch.join('\n') }
}

async function workingFilePatch(directory: string, path: string, added: boolean) {
  try {
    const { preview } = await readWorkspaceFile(await realpath(directory), path, 'text')
    return wholeFilePatch(preview, added)
  } catch {
    throw fileUnavailable()
  }
}

export class GitWorkspaceReader implements WorkspaceGitPort {
  async overview(directory: string): Promise<WorkspaceGitOverview> {
    try {
      const [output, prefix] = await Promise.all([
        git(directory, [
          'status',
          '--porcelain=v2',
          '-z',
          '--branch',
          '--no-ahead-behind',
          '--find-renames',
          '--untracked-files=all',
          '--',
          '.'
        ]),
        git(directory, ['rev-parse', '--show-prefix'])
      ])
      return parseStatus(output, prefix.replace(/\n$/, ''))
    } catch (error) {
      if (isConfirmedNonRepositoryError(error)) return { kind: 'non-repository' }
      return unavailable()
    }
  }

  async history(directory: string, head: string, skip: number) {
    const output = await git(directory, [
      'log',
      '--no-show-signature',
      '--no-notes',
      '--no-decorate',
      '--topo-order',
      '-z',
      '--format=%H%x00%P%x00%s',
      '--skip=' + skip,
      '-n',
      String(pageSize + 1),
      head + '^{commit}',
      '--'
    ]).catch(unavailable)
    const fields = output.split('\0')
    const commits: WorkspaceGitCommit[] = []
    for (let i = 0; fields[i]; i += 3) {
      commits.push({
        id: fields[i],
        parents: fields[i + 1].split(' ').filter(Boolean),
        subject: fields[i + 2]
      })
    }
    return { commits: commits.slice(0, pageSize), more: commits.length > pageSize }
  }

  async commitFiles(directory: string, commit: string) {
    const output = await git(directory, [
      ...showCommit,
      ...diffOptions,
      '--name-status',
      '-z',
      commit + '^{commit}',
      '--',
      '.'
    ]).catch(unavailable)
    const fields = output.split('\0')
    const changes: WorkspaceGitChange[] = []
    for (let i = 0; fields[i];) {
      const status = fields[i++][0]
      const previousPath = status === 'R' || status === 'C' ? fields[i++] : undefined
      const path = fields[i++]
      if (isWorkspaceGitStatus(status) && isWorkspaceFilePath(path)) {
        changes.push({
          status,
          path,
          ...(isWorkspaceFilePath(previousPath) ? { previousPath } : {})
        })
      }
    }
    return changes
  }

  async diff(
    directory: string,
    { change, comparison }: WorkspaceGitSelection
  ): Promise<WorkspaceGitDiff> {
    if (comparison === 'working' && change.status === '?')
      return workingFilePatch(directory, change.path, true)
    const conflict = comparison === 'working' && change.status === 'U'
    const command =
      typeof comparison === 'object'
        ? [...showCommit, comparison.commit + '^{commit}']
        : comparison === 'staged'
          ? ['diff', '--cached']
          : ['diff']
    if (conflict) command.push('-c') // Include resolutions that match just one parent.
    const paths = change.previousPath ? [change.previousPath, change.path] : [change.path]
    const readPatch = (args: string[]) =>
      git(directory, [
        '-c',
        'diff.suppressBlankEmpty=false',
        ...args,
        ...diffOptions,
        // Even an all-newline file within the preview limit fits in this much context.
        '--unified=' + previewBytes,
        '--',
        ...paths
      ])
    try {
      let text = await readPatch(command)
      if (conflict && text && !hasDiffContent.test(text)) {
        // Combined diffs omit the body for some conflict resolutions, e.g. deletion.
        for (const stage of ['--ours', '--theirs']) {
          const candidate = await readPatch(['diff', stage])
          if (hasDiffContent.test(candidate)) {
            text = candidate
            break
          }
        }
        if (!hasDiffContent.test(text) && /^\+\+\+ (?!\/dev\/null$)/m.test(text))
          return workingFilePatch(directory, change.path, false)
      }
      if (Buffer.byteLength(text) > previewBytes) return { kind: 'too-large' }
      if (/^Binary files /m.test(text)) return { kind: 'binary' }
      // Git emits only metadata for an unchanged rename, copy or executable-bit change.
      if (/^@@/m.test(text) || !/^(?:similarity index 100%|old mode )/m.test(text)) {
        return { kind: 'patch', text }
      }
      if (comparison === 'working') return workingFilePatch(directory, change.path, false)
      const revision = comparison === 'staged' ? '' : comparison.commit
      const bytes = await readGitBlob(directory, revision + ':./' + change.path, previewBytes)
      return wholeFilePatch(classifyWorkspaceFile(bytes, change.path, false), false)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
        return { kind: 'too-large' }
      return unavailable()
    }
  }
}

function parseStatus(output: string, prefix: string): WorkspaceGitOverview {
  let head: string | null = null
  let branch: string | null = null
  const staged: WorkspaceGitChange[] = []
  const working: WorkspaceGitChange[] = []
  const fields = output.split('\0')
  // Porcelain v2 paths are repository-relative, even when the opened project is a subdirectory.
  const relative = (path: string) => (path.startsWith(prefix) ? path.slice(prefix.length) : '')
  for (let i = 0; i < fields.length; i++) {
    const record = fields[i]
    if (record.startsWith('# branch.oid ')) {
      const value = record.slice(13)
      head = value === '(initial)' ? null : value
    } else if (record.startsWith('# branch.head ')) {
      const value = record.slice(14)
      branch = value === '(detached)' ? null : value
    } else if (record.startsWith('? ')) {
      const path = relative(record.slice(2))
      if (isWorkspaceFilePath(path)) working.push({ path, status: '?' })
    } else if (record[0] === '1' || record[0] === '2' || record[0] === 'u') {
      // Fixed metadata fields precede the verbatim path, which may contain spaces or newlines.
      const count = record[0] === '1' ? 8 : record[0] === '2' ? 9 : 10
      let offset = 0
      for (let field = 0; field < count; field++) offset = record.indexOf(' ', offset) + 1
      const path = relative(record.slice(offset))
      const previousPath = record[0] === '2' ? relative(fields[++i]) : undefined
      if (!isWorkspaceFilePath(path)) continue
      if (record[0] === 'u') {
        working.push({ path, status: 'U' })
        continue
      }
      const add = (list: WorkspaceGitChange[], status: string) => {
        if (!isWorkspaceGitStatus(status)) return
        const renamed = (status === 'R' || status === 'C') && isWorkspaceFilePath(previousPath)
        list.push({ path, status, ...(renamed ? { previousPath } : {}) })
      }
      add(staged, record[2])
      add(working, record[3])
    }
  }
  return { kind: 'repository', branch, head, staged, working }
}
