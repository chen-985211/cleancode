import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BranchWorkspaceDirectoryPort } from '../../../../src/contexts/project/application/ports/BranchWorkspaceDirectoryPort'
import { FileSystemBranchWorkspaceDirectoryResolver } from '../../../../src/contexts/project/infrastructure/filesystem/FileSystemBranchWorkspaceDirectoryResolver'

describe('branch workspace directory', () => {
  const resolver: BranchWorkspaceDirectoryPort = new FileSystemBranchWorkspaceDirectoryResolver()
  const directory = join(tmpdir(), 'cleancode-projects')
  const input = {
    projectDirectory: join(directory, 'client-a', 'api'),
    location: 'home',
    branchName: 'feat/login'
  } as const

  it('gives same-name repositories distinct, stable paths under home and preserves nearby paths', () => {
    const first = resolver.resolveBranchWorkspaceDirectory(input)
    expect(
      resolver.resolveBranchWorkspaceDirectory({
        ...input,
        projectDirectory: join(directory, 'client-b', 'api')
      })
    ).not.toBe(first)
    expect(resolver.resolveBranchWorkspaceDirectory({ ...input, reservedDirectory: first })).toBe(
      first
    )
    expect(resolver.resolveBranchWorkspaceDirectory({ ...input, location: 'nearby' })).toBe(
      join(directory, 'client-a', 'worktrees', 'api', 'feat', 'login')
    )
  })

  it('only accepts the old home path for the matching frozen project name and branch', () => {
    const legacy = join(homedir(), '.cleancode', 'worktrees', 'api', 'feat', 'login')
    const first = resolver.resolveBranchWorkspaceDirectory(input)
    expect(first).not.toBe(legacy)
    expect(resolver.resolveBranchWorkspaceDirectory({ ...input, reservedDirectory: legacy })).toBe(
      legacy
    )
    for (const reservedDirectory of [join(legacy, 'other'), directory]) {
      expect(resolver.resolveBranchWorkspaceDirectory({ ...input, reservedDirectory })).toBe(first)
    }
  })
})
