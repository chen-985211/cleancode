import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { copyWorkspaceFiles } from './copyWorkspaceFiles'
import { basename, dirname, join, resolve } from 'node:path'

import type {
  BranchWorkspaceDirectoryPort,
  ResolveBranchWorkspaceDirectoryInput
} from '../../application/ports/BranchWorkspaceDirectoryPort'

const worktreesDirectoryName = 'worktrees'

export class FileSystemBranchWorkspaceDirectoryResolver implements BranchWorkspaceDirectoryPort {
  readonly copyWorkspaceFiles = copyWorkspaceFiles
  resolveBranchWorkspaceDirectory(input: ResolveBranchWorkspaceDirectoryInput): string {
    const projectDirectory = resolve(input.projectDirectory)

    const name = basename(projectDirectory)
    const branch = createBranchPathSegments(input.branchName)
    if (input.location !== 'home')
      return join(dirname(projectDirectory), worktreesDirectoryName, name, ...branch)

    const root = join(homedir(), '.cleancode', worktreesDirectoryName)
    // Only an already frozen request may reuse the old, unqualified directory.
    const legacy = join(root, name, ...branch)
    if (input.reservedDirectory === legacy) return legacy
    const projectKey = createHash('sha256').update(projectDirectory).digest('hex').slice(0, 16)
    return join(root, `${name}-${projectKey}`, ...branch)
  }
}

function createBranchPathSegments(branchName: string): string[] {
  return branchName.split('/').map(encodeBranchPathSegment)
}

function encodeBranchPathSegment(segment: string): string {
  const encodedSegment = encodeURIComponent(segment)

  if (encodedSegment === '') {
    return '%00'
  }

  if (encodedSegment === '.') {
    return '%2E'
  }

  if (encodedSegment === '..') {
    return '%2E%2E'
  }

  return encodedSegment
}
