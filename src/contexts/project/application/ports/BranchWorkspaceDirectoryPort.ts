export interface ResolveBranchWorkspaceDirectoryInput {
  readonly reservedDirectory?: string
  readonly location?: 'home' | 'nearby'
  readonly projectDirectory: string
  readonly branchName: string
}

export interface BranchWorkspaceDirectoryPort {
  copyWorkspaceFiles?(
    projectDirectory: string,
    workspaceDirectory: string,
    files: readonly string[]
  ): Promise<void>
  resolveBranchWorkspaceDirectory(input: ResolveBranchWorkspaceDirectoryInput): string
}
