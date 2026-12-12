import { realpath } from 'node:fs/promises'
import {
  isWorkspaceFilePath,
  workspaceFilePreviewLimitKiB,
  type WorkspaceFilePreview
} from '../../application/dto/WorkspaceFiles'
import {
  isGitObjectId,
  isWorkspaceGitStatus,
  workspaceGitMainBranch,
  type WorkspaceGitChange,
  type WorkspaceGitCommit,
  type WorkspaceGitDiff,
  type WorkspaceGitHistory,
  type WorkspaceGitOverview,
  type WorkspaceGitSelection
} from '../../application/dto/WorkspaceGit'
import type { WorkspaceGitPort } from '../../application/ports/WorkspaceGitPort'
import { createProjectError } from '../../application/errors/ProjectErrors'
import { readGitCommit } from './GitBaseCommit'
import {
  forEachGitLine,
  forEachGitRecord,
  isConfirmedNonRepositoryError,
  runGit,
  runGitBuffer
} from './GitProcess'
import {
  classifyWorkspaceFile,
  decodeWorkspaceText,
  readWorkspaceGitFile,
  unavailable as fileUnavailable
} from './WorkspaceFileContents'

const pageSize = 50
const previewBytes = workspaceFilePreviewLimitKiB * 1024
const hasDiffContent = /^(?:@@|Binary files )/m
const gitReadOptions = ['--no-optional-locks', '--literal-pathspecs']
const diffOptions = [
  '--no-ext-diff',
  '--no-textconv',
  '--no-color',
  '--find-renames',
  '--relative',
  '--submodule=short'
]

function git(directory: string, args: string[]) {
  return runGit(directory, [...gitReadOptions, ...args])
}

async function workspaceLocation(directory: string, includeMain = false) {
  // --revs-only omits a missing ref. Read it with the prefix to avoid spawning
  // another process on every status refresh. A directory can itself contain LF.
  const args = ['rev-parse', '--show-prefix']
  if (includeMain) args.push('--revs-only', `refs/remotes/${workspaceGitMainBranch}^{commit}`)
  const lines = (await git(directory, args)).replace(/\n$/, '').split('\n')
  const originMain = isGitObjectId(lines.at(-1)) ? lines.pop() : undefined
  return { prefix: lines.join('\n'), originMain }
}

async function readMainAncestry(directory: string, head: string, id: string) {
  try {
    const shallow =
      (await git(directory, ['rev-parse', '--is-shallow-repository'])).trim() === 'true'
    if (head === id) return { id, shared: [id], shallow }
    const bases = await git(directory, ['merge-base', '--all', head, id]).catch((error) => {
      // Exit 1 means the two visible histories have no common ancestor.
      if (error.code === 1) return ''
      throw error
    })
    return { id, shared: bases.split('\n').filter(Boolean), shallow }
  } catch {
    // A removed tracking ref or unavailable object must not hide the checkout history.
    return undefined
  }
}

function unavailable(): never {
  throw createProjectError('WORKSPACE_GIT_UNAVAILABLE', 'Could not read the requested Git changes.')
}

async function commitDiffCommand(directory: string, id: string) {
  const revision = id + '^{commit}'
  const ancestry = await git(directory, ['rev-list', '--parents', '-1', revision, '--']).catch(
    unavailable
  )
  const parent = ancestry.trim().split(' ')[1]
  if (parent) return ['diff', parent, revision]

  // rev-list hides parents at a shallow boundary. Only a root commit has no parent header.
  let inHeader = true
  let originalParent: string | undefined
  await forEachGitLine(directory, ['cat-file', 'commit', revision], (line) => {
    if (!line) inHeader = false
    if (inHeader && !originalParent && line.startsWith('parent ')) originalParent = line.slice(7)
  }).catch(unavailable)
  if (!originalParent) return ['diff-tree', '--root', '-r', '--no-commit-id', revision]
  if (await readGitCommit(directory, originalParent)) return ['diff', originalParent, revision]
  throw createProjectError(
    'WORKSPACE_GIT_HISTORY_INCOMPLETE',
    'The parent commit is unavailable in this checkout.'
  )
}

function exactFilePathspec(path: string) {
  const start = path.lastIndexOf('/') + 1
  const directory = path.slice(0, start).replace(/[[*?\\]/g, '\\$&')
  // Even a literal Git pathspec selects its descendants. Escaping the first character
  // of the filename forces a full glob match, including for ordinary filenames.
  const filename = path.slice(start).replace(/^.|[[*?\\]/gsu, '\\$&')
  // Root-relative pathspecs bypass OS path normalization, preserving the glob escapes on Windows.
  return ':(top,glob)' + directory + filename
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
    const preview = await readWorkspaceGitFile(await realpath(directory), path)
    return wholeFilePatch(preview, added)
  } catch {
    throw fileUnavailable()
  }
}

export class GitWorkspaceReader implements WorkspaceGitPort {
  async overview(directory: string): Promise<WorkspaceGitOverview> {
    try {
      const { prefix, originMain } = await workspaceLocation(directory, true)
      return await readStatus(directory, prefix, originMain)
    } catch (error) {
      if (isConfirmedNonRepositoryError(error)) return { kind: 'non-repository' }
      return unavailable()
    }
  }

  async history(
    directory: string,
    head: string,
    skip: number,
    originMain?: string
  ): Promise<WorkspaceGitHistory> {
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
    const ancestry = originMain && (await readMainAncestry(directory, head, originMain))
    return {
      commits: commits.slice(0, pageSize),
      more: commits.length > pageSize,
      ...(ancestry ? { originMain: ancestry } : {})
    }
  }

  async commitFiles(directory: string, commit: string) {
    const command = await commitDiffCommand(directory, commit)
    const changes: WorkspaceGitChange[] = []
    let status: string | undefined
    let previousPath: string | undefined
    await forEachGitRecord(
      directory,
      [...gitReadOptions, ...command, ...diffOptions, '--name-status', '-z', '--', '.'],
      (field) => {
        if (status === undefined) {
          status = field[0]
          return
        }
        if ((status === 'R' || status === 'C') && previousPath === undefined) {
          previousPath = field
          return
        }
        if (isWorkspaceGitStatus(status) && isWorkspaceFilePath(field)) {
          changes.push({
            status,
            path: field,
            ...(isWorkspaceFilePath(previousPath) ? { previousPath } : {})
          })
        }
        status = undefined
        previousPath = undefined
      }
    ).catch(unavailable)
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
        ? await commitDiffCommand(directory, comparison.commit)
        : comparison === 'staged'
          ? ['diff', '--cached']
          : ['diff']
    if (conflict) command.push('-c') // Include resolutions that match just one parent.
    const { prefix } = await workspaceLocation(directory).catch(unavailable)
    const paths = change.previousPath ? [change.previousPath, change.path] : [change.path]
    const pathspecs = paths.map((path) => exactFilePathspec(prefix + path))
    const readPatch = async (args: string[]) =>
      decodeWorkspaceText(
        await runGitBuffer(
          directory,
          [
            '--no-optional-locks',
            '--no-literal-pathspecs',
            '-c',
            'diff.suppressBlankEmpty=false',
            ...args,
            ...diffOptions,
            // Even an all-newline file within the preview limit fits in this much context.
            '--unified=' + previewBytes,
            '--',
            ...pathspecs
          ],
          previewBytes
        )
      )
    try {
      let text = await readPatch(command)
      if (text === null) return { kind: 'binary' }
      if (conflict && text && !hasDiffContent.test(text)) {
        // Combined diffs omit the body for some conflict resolutions, e.g. deletion.
        for (const stage of ['--ours', '--theirs']) {
          const candidate = await readPatch(['diff', stage])
          if (candidate === null) return { kind: 'binary' }
          if (hasDiffContent.test(candidate)) {
            text = candidate
            break
          }
        }
        if (!hasDiffContent.test(text) && /^\+\+\+ (?!\/dev\/null$)/m.test(text))
          return workingFilePatch(directory, change.path, false)
      }
      if (/^Binary files /m.test(text)) return { kind: 'binary' }
      // Git emits only metadata for an unchanged rename, copy or executable-bit change.
      if (/^@@/m.test(text) || !/^(?:similarity index 100%|old mode )/m.test(text)) {
        return { kind: 'patch', text }
      }
      if (comparison === 'working') return workingFilePatch(directory, change.path, false)
      const revision = comparison === 'staged' ? '' : comparison.commit
      const bytes = await runGitBuffer(
        directory,
        ['--no-optional-locks', 'cat-file', 'blob', revision + ':./' + change.path],
        previewBytes
      )
      return wholeFilePatch(classifyWorkspaceFile(bytes, change.path, false), false)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
        return { kind: 'too-large' }
      return unavailable()
    }
  }
}

async function readStatus(
  directory: string,
  prefix: string,
  originMain?: string
): Promise<WorkspaceGitOverview> {
  let head: string | null = null
  let branch: string | null = null
  let upstream: string | undefined
  const staged: WorkspaceGitChange[] = []
  const working: WorkspaceGitChange[] = []
  let renameRecord: string | undefined
  // Porcelain v2 paths are repository-relative, even when the opened project is a subdirectory.
  const relative = (path: string) => (path.startsWith(prefix) ? path.slice(prefix.length) : '')
  await forEachGitRecord(
    directory,
    [
      ...gitReadOptions,
      'status',
      '--porcelain=v2',
      '-z',
      '--branch',
      '--no-ahead-behind',
      '--find-renames',
      '--untracked-files=all',
      '--',
      '.'
    ],
    (field) => {
      if (!renameRecord && field.startsWith('2 ')) {
        renameRecord = field
        return
      }
      const record = renameRecord ?? field
      const previousPath = renameRecord ? relative(field) : undefined
      renameRecord = undefined
      if (record.startsWith('# branch.oid ')) {
        const value = record.slice(13)
        head = value === '(initial)' ? null : value
      } else if (record.startsWith('# branch.head ')) {
        const value = record.slice(14)
        branch = value === '(detached)' ? null : value
      } else if (record.startsWith('# branch.upstream ')) {
        upstream = record.slice('# branch.upstream '.length)
      } else if (record.startsWith('? ')) {
        const path = relative(record.slice(2))
        if (isWorkspaceFilePath(path)) working.push({ path, status: '?' })
      } else if (record[0] === '1' || record[0] === '2' || record[0] === 'u') {
        // Fixed metadata fields precede the verbatim path, which may contain spaces or newlines.
        const count = record[0] === '1' ? 8 : record[0] === '2' ? 9 : 10
        let offset = 0
        for (let field = 0; field < count; field++) offset = record.indexOf(' ', offset) + 1
        const path = relative(record.slice(offset))
        if (!isWorkspaceFilePath(path)) return
        if (record[0] === 'u') {
          working.push({ path, status: 'U' })
          return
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
  )
  // Status may still name a deleted upstream. Only decorate resolved remote refs.
  const upstreamId =
    upstream === workspaceGitMainBranch
      ? originMain
      : upstream && (await readGitCommit(directory, 'refs/remotes/' + upstream))
  return {
    kind: 'repository',
    branch,
    head,
    staged,
    working,
    ...(originMain ? { originMain } : {}),
    ...(upstream && upstreamId ? { upstream: { name: upstream, id: upstreamId } } : {})
  }
}
