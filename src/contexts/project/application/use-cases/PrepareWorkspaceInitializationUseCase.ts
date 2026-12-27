import { createProjectError } from '../errors/ProjectErrors'
import {
  sameProjectIssue,
  type ProjectIssueReference
} from '../../domain/value-objects/ProjectIssue'
import type { ProjectRepository } from '../ports/ProjectRepository'
import { normalizeNewBranchName } from '../../domain/value-objects/GitBranchName'
import type { ProjectRegistryRepository } from '../ports/ProjectRegistryRepository'
import type { GitWorkspacePort } from '../ports/GitWorkspacePort'
import type { BranchWorkspaceDirectoryPort } from '../ports/BranchWorkspaceDirectoryPort'
import type { WorkspaceInitializationRepository } from '../ports/WorkspaceInitializationRepository'
import type { WorkspaceInitializationContentPort } from '../ports/WorkspaceInitializationContentPort'
import type { CreateBranchWorkspaceCommand } from './CreateBranchWorkspaceUseCase'
import { ProjectWorkspaceTransactionCoordinator } from './ProjectWorkspaceTransactionCoordinator'
import { Project, type ProjectSnapshot } from '../../domain/aggregates/Project'
import {
  WorkspaceInitialization,
  type WorkspaceInitializationSnapshot
} from '../../domain/aggregates/WorkspaceInitialization'
import {
  resolveWorkspaceDefaults,
  type WorkspaceDefaultsResolution,
  type WorkspaceDefaults
} from '../../domain/value-objects/WorkspaceDefaults'
import { getAppErrorCode } from '../../../../shared-kernel/application/errors/AppError'

import { listWorkspaceBaseBranches } from './listWorkspaceBaseBranches'
import type { WorkspaceBaseBranchPort } from '../ports/WorkspaceBaseBranchPort'

export interface CreateInitializedWorkspaceCommand {
  readonly selectWorkspace?: boolean
  readonly baseBranch?: string
  readonly baseRef?: string
  readonly issue?: ProjectIssueReference
  readonly projectDirectory: string
  readonly branchName: string
  readonly requestId?: string
  readonly defaults?: WorkspaceDefaults
}

export interface BeginEmptyCanvasInitializationCommand {
  readonly projectDirectory: string
  readonly workspaceId: string
  readonly requestId: string
  readonly defaults: WorkspaceDefaults
}

export interface WorkspaceInitializationPreparationDependencies {
  readonly projects: ProjectRepository
  readonly registry: ProjectRegistryRepository
  readonly baseBranches: WorkspaceBaseBranchPort
  readonly git: GitWorkspacePort
  readonly directories: BranchWorkspaceDirectoryPort
  readonly repository: WorkspaceInitializationRepository
  readonly content: WorkspaceInitializationContentPort
  readonly transactions: ProjectWorkspaceTransactionCoordinator
  readonly createWorkspace: (
    command: CreateBranchWorkspaceCommand,
    onWorktreeCreated?: () => Promise<void>
  ) => Promise<ProjectSnapshot>
}

export class PrepareWorkspaceInitializationUseCase {
  private readonly requests = new ProjectWorkspaceTransactionCoordinator()
  private readonly pendingReservations = new Set<{ readonly directory: string }>()
  constructor(private readonly dependencies: WorkspaceInitializationPreparationDependencies) {}

  async listBaseBranches(projectDirectory: string) {
    const project = await this.requireProject(projectDirectory)
    const result = await listWorkspaceBaseBranches(
      this.dependencies.baseBranches,
      project.directory,
      project.workspaces.find((item) => item.isCurrent)?.gitBranch ?? null
    )
    const { creation } = await this.dependencies.repository.getDefaults(project.id)
    if (!creation) return result
    const local =
      creation.base === 'local'
        ? result.branches.find((ref) => ref.startsWith('refs/heads/'))
        : undefined
    return { ...result, defaultBranch: local ?? result.defaultBranch, prefix: creation.prefix }
  }

  async getDefaults(projectDirectory: string): Promise<WorkspaceDefaultsResolution> {
    return this.reconcileDefaults(projectDirectory)
  }
  async saveDefaults(
    projectDirectory: string,
    defaults: WorkspaceDefaults
  ): Promise<WorkspaceDefaultsResolution> {
    return this.reconcileDefaults(projectDirectory, defaults)
  }
  private async reconcileDefaults(
    projectDirectory: string,
    replacement?: WorkspaceDefaults
  ): Promise<WorkspaceDefaultsResolution> {
    return this.dependencies.transactions.run(projectDirectory, async () => {
      const project = await this.requireProject(projectDirectory)
      const value = replacement ?? (await this.dependencies.repository.getDefaults(project.id))
      const result = resolveWorkspaceDefaults(
        value,
        await this.dependencies.content.listTemplateIds(project.id)
      )
      if (replacement || result.removedTemplateIds.length)
        await this.dependencies.repository.saveDefaults(project.id, result.defaults)
      return result
    })
  }
  async create(command: CreateInitializedWorkspaceCommand): Promise<ProjectSnapshot> {
    const branchName = normalizeNewBranchName(command.branchName)
    const requestId = command.requestId ?? globalThis.crypto.randomUUID()
    return this.requests.run(requestId, () =>
      this.createOnce({ ...command, branchName, requestId })
    )
  }
  async beginEmpty(
    command: BeginEmptyCanvasInitializationCommand
  ): Promise<WorkspaceInitializationSnapshot> {
    return this.requests.run(`${command.projectDirectory}:${command.workspaceId}`, async () => {
      const project = await this.requireProject(command.projectDirectory)
      const existing = await this.dependencies.repository.find(command.requestId)
      if (existing) {
        this.assertRequest(existing, project, command.workspaceId)
        return existing
      }
      const workspace = project.workspaces.find((item) => item.workspaceId === command.workspaceId)
      if (!workspace) stale()
      const operation = WorkspaceInitialization.create({
        id: command.requestId,
        projectId: project.id,
        projectDirectory: project.directory,
        workspaceId: workspace.workspaceId,
        workspaceDirectory: workspace.directory,
        branchName: workspace.gitBranch,
        defaults: command.defaults,
        mode: 'empty-canvas'
      })
      if (!(await this.dependencies.content.isEmpty(operation.toSnapshot()))) {
        throw createProjectError(
          'WORKSPACE_INITIALIZATION_CANVAS_NOT_EMPTY',
          'The canvas already contains objects.'
        )
      }
      const active = (
        await this.dependencies.repository.list(project.id, workspace.workspaceId)
      ).find((item) => item.stage !== 'complete' && item.stage !== 'cancelled')
      if (active)
        throw createProjectError(
          'WORKSPACE_INITIALIZATION_CONFLICT',
          'This workspace already has an unfinished initialization.'
        )
      await this.dependencies.repository.save(operation.toSnapshot())
      await this.prepareItems(operation)
      operation.activate()
      await this.dependencies.repository.save(operation.toSnapshot())
      return operation.toSnapshot()
    })
  }

  async list(
    projectDirectory: string,
    workspaceId?: string
  ): Promise<readonly WorkspaceInitializationSnapshot[]> {
    const project = await this.requireProject(projectDirectory)
    return this.dependencies.repository.list(project.id, workspaceId)
  }

  async cancelOne(projectDirectory: string, initializationId: string): Promise<void> {
    const project = await this.requireProject(projectDirectory)
    const snapshot = await this.dependencies.repository.find(initializationId)
    if (
      !snapshot ||
      snapshot.projectId !== project.id ||
      snapshot.projectDirectory !== project.directory
    )
      stale()
    const operation = WorkspaceInitialization.restore(snapshot)
    operation.cancel()
    await this.dependencies.repository.save(operation.toSnapshot())
  }

  async cancel(projectDirectory: string, workspaceId?: string): Promise<void> {
    if (workspaceId === undefined) {
      // Reopening the directory can restore the same project ID after removal.
      for (const reservation of this.pendingReservations) {
        if (reservation.directory === projectDirectory) this.pendingReservations.delete(reservation)
      }
    }
    const project = await this.dependencies.projects.findByDirectory(projectDirectory)
    if (!project) return
    for (const snapshot of await this.dependencies.repository.list(project.id, workspaceId)) {
      if (snapshot.stage === 'cancelled' || snapshot.stage === 'complete') continue
      const operation = WorkspaceInitialization.restore(snapshot)
      operation.cancel()
      await this.dependencies.repository.save(operation.toSnapshot())
    }
  }

  private async createOnce(
    command: CreateInitializedWorkspaceCommand & { readonly requestId: string }
  ): Promise<ProjectSnapshot> {
    let project = await this.requireProject(command.projectDirectory)
    let snapshot = await this.dependencies.repository.find(command.requestId)
    if (!snapshot) snapshot = await this.reserveWorkspace(project, command)
    await this.getDefaults(project.directory)
    this.assertRequest(snapshot, project, snapshot.workspaceId)
    if (
      snapshot.branchName !== command.branchName.trim() ||
      snapshot.mode !== 'new-workspace' ||
      (command.baseBranch !== undefined && snapshot.baseBranch !== command.baseBranch) ||
      (command.baseRef !== undefined && snapshot.baseRef !== command.baseRef) ||
      (command.issue && !sameProjectIssue(snapshot.issue, command.issue))
    ) {
      throw createProjectError(
        'WORKSPACE_INITIALIZATION_CONFLICT',
        'Workspace creation request has different contents.'
      )
    }
    const reserved = snapshot
    if (!project.workspaces.some((workspace) => workspace.workspaceId === reserved.workspaceId)) {
      const inspection = await this.dependencies.git.inspectRepository(project.directory)
      const matching = inspection.branches.find(
        (branch) =>
          branch.name === reserved.branchName &&
          branch.worktreeDirectory === reserved.workspaceDirectory
      )
      if (matching) {
        if (!snapshot.worktreeCreated)
          throw createProjectError(
            'WORKSPACE_INITIALIZATION_CONFLICT',
            'An existing worktree has no creation receipt for this request.'
          )
        const discovered = project.workspaces.find(
          (workspace) =>
            workspace.directory === snapshot!.workspaceDirectory &&
            workspace.gitBranch === snapshot!.branchName
        )
        if (discovered) {
          const rebound = WorkspaceInitialization.restore(snapshot)
          rebound.rebindDiscoveredWorkspace(discovered.workspaceId)
          if (!(await this.dependencies.content.isEmpty(rebound.toSnapshot())))
            throw createProjectError(
              'WORKSPACE_INITIALIZATION_CANVAS_NOT_EMPTY',
              'The discovered workspace already contains objects.'
            )
          await this.dependencies.repository.save(rebound.toSnapshot())
          snapshot = rebound.toSnapshot()
          project = await this.dependencies.transactions.run(project.directory, async () => {
            const latest = await this.requireProject(command.projectDirectory)
            const recovered = snapshot!.issue
              ? Project.fromSnapshot(latest).linkWorkspaceIssue(
                  discovered.workspaceId,
                  snapshot!.issue
                )
              : Project.fromSnapshot(latest)
            const selected =
              command.selectWorkspace === false
                ? recovered
                : recovered.switchCurrentWorkspace(discovered.workspaceId)
            await this.dependencies.projects.save(selected)
            return selected.toSnapshot()
          })
        } else project = await this.recoverWorkspace(snapshot, command.selectWorkspace)
      } else {
        project = await this.dependencies.createWorkspace(
          {
            ...(snapshot.creation ? { location: snapshot.creation.location } : {}),
            ...(snapshot.baseRef ? { baseRef: snapshot.baseRef } : {}),
            ...(snapshot.issue ? { issue: snapshot.issue } : {}),
            projectDirectory: project.directory,
            branchName: command.branchName,
            workspaceId: snapshot.workspaceId,
            reservedDirectory: snapshot.workspaceDirectory,
            selectWorkspace: command.selectWorkspace
          },
          async () => {
            const confirmed = WorkspaceInitialization.restore(snapshot!)
            confirmed.confirmWorktreeCreated()
            await this.dependencies.repository.save(confirmed.toSnapshot())
            snapshot = confirmed.toSnapshot()
          }
        )
      }
    }
    if (
      command.selectWorkspace !== false &&
      !project.workspaces.some(
        (workspace) => workspace.workspaceId === snapshot!.workspaceId && workspace.isCurrent
      )
    ) {
      const targetId = snapshot.workspaceId
      project = await this.dependencies.transactions.run(project.directory, async () => {
        const latest = await this.requireProject(command.projectDirectory)
        const selected = Project.fromSnapshot(latest).switchCurrentWorkspace(targetId)
        await this.dependencies.projects.save(selected)
        return selected.toSnapshot()
      })
    }
    await this.activateWorkspace(project, snapshot)
    // Background creation returns the target for loading without persisting a new selection.
    return command.selectWorkspace === false
      ? Project.fromSnapshot(project).switchCurrentWorkspace(snapshot.workspaceId).toSnapshot()
      : project
  }

  async resumePreparedWorkspace(
    pending: WorkspaceInitializationSnapshot
  ): Promise<WorkspaceInitializationSnapshot> {
    return this.requests.run(pending.id, async () => {
      const project = await this.requireProject(pending.projectDirectory)
      const current = await this.dependencies.repository.find(pending.id)
      if (
        !current ||
        current.projectId !== pending.projectId ||
        current.workspaceDirectory !== pending.workspaceDirectory ||
        current.mode !== 'new-workspace'
      )
        stale()
      this.assertRequest(current, project, pending.workspaceId)
      if (current.stage !== 'prepared') return current
      return this.activateWorkspace(project, current)
    })
  }

  private async activateWorkspace(
    project: ProjectSnapshot,
    snapshot: WorkspaceInitializationSnapshot
  ): Promise<WorkspaceInitializationSnapshot> {
    if (snapshot.stage === 'prepared' && snapshot.creation?.files.length) {
      const target = project.workspaces.find((w) => w.workspaceId === snapshot.workspaceId)
      const directories = this.dependencies.directories
      if (
        !snapshot.worktreeCreated ||
        !snapshot.branchName ||
        !target ||
        target.directory !== snapshot.workspaceDirectory ||
        target.gitBranch !== snapshot.branchName ||
        !directories.copyWorkspaceFiles ||
        directories.resolveBranchWorkspaceDirectory({
          projectDirectory: project.directory,
          branchName: snapshot.branchName,
          reservedDirectory: snapshot.workspaceDirectory,
          location: snapshot.creation.location
        }) !== target.directory
      )
        stale()
      await directories.copyWorkspaceFiles(
        project.directory,
        target.directory,
        snapshot.creation.files
      )
    }
    const operation = WorkspaceInitialization.restore(snapshot)
    operation.activate()
    await this.dependencies.repository.save(operation.toSnapshot())
    return operation.toSnapshot()
  }

  private async reserveWorkspace(
    project: ProjectSnapshot,
    command: CreateInitializedWorkspaceCommand & { readonly requestId: string }
  ): Promise<WorkspaceInitializationSnapshot> {
    const reservation = { directory: project.directory }
    this.pendingReservations.add(reservation)
    try {
      const inspection = await this.dependencies.git.inspectRepository(project.directory)
      if (inspection.localBranches.includes(command.branchName.trim())) {
        throw createProjectError('GIT_BRANCH_ALREADY_EXISTS', 'Git branch already exists.')
      }
      const baseRef = command.baseBranch
        ? await this.dependencies.baseBranches.resolve(project.directory, command.baseBranch)
        : command.baseRef
      return await this.dependencies.transactions.run(project.directory, async () => {
        const current = await this.requireProject(project.directory)
        if (current.id !== project.id || !this.pendingReservations.has(reservation)) stale()
        const defaults =
          command.defaults ?? (await this.dependencies.repository.getDefaults(project.id))
        const workspaceDirectory = this.dependencies.directories.resolveBranchWorkspaceDirectory({
          projectDirectory: project.directory,
          branchName: command.branchName.trim(),
          location: defaults.creation?.location
        })
        const operation = WorkspaceInitialization.create({
          ...(baseRef ? { baseRef } : {}),
          ...(command.baseBranch ? { baseBranch: command.baseBranch } : {}),
          ...(command.issue ? { issue: command.issue } : {}),
          id: command.requestId,
          projectId: project.id,
          projectDirectory: project.directory,
          workspaceId: globalThis.crypto.randomUUID(),
          workspaceDirectory,
          branchName: command.branchName.trim(),
          mode: 'new-workspace',
          defaults
        })
        await this.dependencies.repository.save(operation.toSnapshot())
        await this.prepareItems(operation)
        return operation.toSnapshot()
      })
    } finally {
      this.pendingReservations.delete(reservation)
    }
  }

  private async recoverWorkspace(
    snapshot: WorkspaceInitializationSnapshot,
    selectWorkspace = true
  ): Promise<ProjectSnapshot> {
    return this.dependencies.transactions.run(snapshot.projectDirectory, async () => {
      const project = await this.requireProject(snapshot.projectDirectory)
      if (
        project.workspaces.some((workspace) => workspace.directory === snapshot.workspaceDirectory)
      ) {
        throw createProjectError(
          'WORKSPACE_INITIALIZATION_CONFLICT',
          'The worktree is already registered with another identity.'
        )
      }
      const inspection = await this.dependencies.git.inspectRepository(snapshot.projectDirectory)
      if (
        !inspection.branches.some(
          (branch) =>
            branch.name === snapshot.branchName &&
            branch.worktreeDirectory === snapshot.workspaceDirectory
        )
      )
        stale()
      const recovered = Project.fromSnapshot(project).addLinkedWorktreeWorkspace({
        selectWorkspace,
        issue: snapshot.issue,
        workspaceId: snapshot.workspaceId,
        displayName: snapshot.branchName!,
        gitBranch: snapshot.branchName!,
        directory: snapshot.workspaceDirectory
      })
      await this.dependencies.projects.save(recovered)
      return recovered.toSnapshot()
    })
  }

  private async prepareItems(operation: WorkspaceInitialization): Promise<void> {
    for (const item of operation.toSnapshot().items) {
      try {
        const name =
          item.kind === 'template'
            ? await this.dependencies.content.prepareTemplate(operation.toSnapshot(), item)
            : item.name
        operation.prepare(item.id, name)
      } catch (error) {
        const code = getAppErrorCode(error) ?? 'UNEXPECTED_ERROR'
        if (!operation.discardUnavailableTemplate(item.id, code)) operation.fail(item.id, code)
      }
      await this.dependencies.repository.save(operation.toSnapshot())
    }
  }

  private async requireProject(directory: string): Promise<ProjectSnapshot> {
    const project = await this.dependencies.projects.findByDirectory(directory)
    if (!project) throw createProjectError('PROJECT_NOT_FOUND', 'Project was not found.')
    const registry = await this.dependencies.registry.get()
    if (!registry.projectDirectories.includes(project.directory))
      throw createProjectError('PROJECT_NOT_REMEMBERED', 'Project is no longer remembered.')
    return project
  }
  private assertRequest(
    snapshot: WorkspaceInitializationSnapshot,
    project: ProjectSnapshot,
    workspaceId: string
  ): void {
    if (
      snapshot.projectId !== project.id ||
      snapshot.projectDirectory !== project.directory ||
      snapshot.workspaceId !== workspaceId ||
      snapshot.stage === 'cancelled'
    )
      stale()
  }
}

function stale(): never {
  throw createProjectError(
    'WORKSPACE_INITIALIZATION_SCOPE_STALE',
    'Workspace initialization scope is stale.'
  )
}
