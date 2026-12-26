import type { zhCNErrorsMessages } from '../zh-CN/errors'

export const enErrorsMessages = {
  'error.PROJECT_ISSUE_INVALID': 'The issue or repository changed. Refresh and try again.',
  'error.PROJECT_ISSUE_ALREADY_LINKED': 'This issue already has a workspace. Refresh and open it.',
  'error.GITHUB_CLI_UNAVAILABLE':
    'GitHub CLI was not found. Install gh and run gh auth login, then retry.',
  'error.GITHUB_AUTH_REQUIRED': 'Run gh auth login in a terminal, then refresh.',
  'error.GITHUB_ISSUES_DISABLED':
    'GitHub Issues are disabled for this repository. Choose another task source in the repository settings.',
  'error.GITHUB_PERMISSION_DENIED':
    'Your GitHub account cannot read issues in this repository. Check the account and token permissions.',
  'error.GITHUB_RESOURCE_UNAVAILABLE':
    'The repository or issue does not exist, or your account cannot access it. Check the repository and signed-in account.',
  'error.GITHUB_RATE_LIMITED': 'The GitHub API request limit was reached. Refresh later.',
  'error.GITHUB_REQUEST_FAILED':
    'GitHub request failed. Check your connection, login, and repository access, then retry.',
  'error.GITHUB_REPOSITORY_NOT_CONFIGURED': 'Choose a GitHub repository for this project.',
  'error.GITHUB_BASE_UNAVAILABLE':
    'Could not fetch the base branch. Check the branch name, connection, and Git repository access.',

  'error.AGENT_PROVIDER_UNAVAILABLE':
    'This Agent provider is unavailable. Check its installation and Agent settings, then retry.',
  'error.WORKSPACE_DIRECTORY_IN_USE':
    'This directory is still used by an Agent in another workspace. Stop that Agent or switch its directory before archiving.',
  'error.WORKSPACE_COPY_FAILED':
    'Could not copy files. Check for missing files, symbolic links or conflicting files, then resume creation.',
  'error.WORKSPACE_DEFAULTS_INVALID': 'The defaults are invalid. Select the content again.',
  'error.WORKSPACE_INITIALIZATION_INVALID':
    'The initialization record is invalid. Reopen the project and try again.',
  'error.WORKSPACE_INITIALIZATION_CONFLICT':
    'This action conflicts with saved progress. Resolve the unfinished content first.',
  'error.WORKSPACE_INITIALIZATION_NOT_FOUND': 'This workspace initialization could not be found.',
  'error.WORKSPACE_INITIALIZATION_SCOPE_STALE':
    'The target workspace has changed or is no longer available.',
  'error.WORKSPACE_INITIALIZATION_CANVAS_NOT_EMPTY':
    'The canvas already has content. Defaults are saved; apply them to an empty canvas.',
  'error.WORKSPACE_INITIALIZATION_INTERRUPTED':
    'Preparation was interrupted. You can continue the unfinished content.',
  'error.BLOCK_TEMPLATE_NOT_FOUND':
    'The template was deleted or is unavailable. Skip it and choose another template.',
  'error.AGENT_PROVIDER_DISABLED':
    'This Agent provider is disabled. Enable it in settings and retry.',
  'error.AGENT_PROVIDER_NOT_FOUND': 'This Agent provider could not be found. Check Agent settings.',
  'error.TERMINAL_PROVIDER_AUTHENTICATION_FAILED':
    'The terminal runtime provider could not be authenticated.',
  'error.TERMINAL_PROVIDER_CONTROLLER_BUSY':
    'Another app instance still controls the terminal runtime. Close the duplicate instance and retry.',
  'error.TERMINAL_PROVIDER_IDENTITY_MISMATCH':
    'The terminal runtime identity does not match. The provider was left untouched to protect existing sessions.',
  'error.TERMINAL_PROVIDER_PROTOCOL_UNSUPPORTED':
    'The terminal runtime provider uses an incompatible protocol.',
  'error.TERMINAL_PROVIDER_UNAVAILABLE': 'The terminal runtime provider is unavailable.',
  'error.TERMINAL_RECOVERY_DATA_CORRUPTED': 'The saved terminal recovery data is damaged.',
  'error.TERMINAL_RECOVERY_STORAGE_LIMIT': 'The terminal recovery storage limit was reached.',
  'error.TERMINAL_RECOVERY_VERSION_UNSUPPORTED':
    'The saved terminal recovery data uses an unsupported version.',
  'error.TERMINAL_RUNTIME_NOT_READY':
    'The terminal runtime is still recovering. Wait for it to finish and try again.',
  'error.TERMINAL_SESSION_RETENTION_NOT_ALLOWED':
    'This terminal session cannot stay alive after the app exits.',
  'error.BLOCK_GRAPH_SNAPSHOT_CORRUPTED':
    'The project canvas data is corrupted. Restore the data before opening it.',
  'error.BLOCK_GRAPH_SNAPSHOT_VERSION_UNSUPPORTED':
    'The project canvas data uses a newer version. Upgrade cleancode to open it.',
  'error.BRANCH_WORKSPACE_HAS_UNCOMMITTED_CHANGES':
    'The workspace has uncommitted changes and cannot be archived.',
  'error.BRANCH_WORKSPACE_NOT_FOUND': 'The branch workspace does not exist. Refresh and try again.',
  'error.GIT_BRANCH_NAME_INVALID': 'Invalid Git branch name. Edit the name and try again.',
  'error.GIT_WORKSPACE_BASE_UNAVAILABLE':
    'Could not use this base branch. Retry or choose another branch.',
  'error.GIT_BRANCH_ALREADY_EXISTS':
    'The Git branch already exists, so a workspace with the same name cannot be created.',
  'error.GIT_BRANCH_CHECKED_OUT_IN_WORKTREE':
    'This branch is bound to another worktree and cannot be checked out in the default workspace.',
  'error.GIT_BRANCH_NOT_FOUND': 'The Git branch does not exist. Refresh the branch list and retry.',
  'error.GIT_WORKTREE_LOCKED': 'Git locked this workspace. Check the lock details and retry.',
  'error.COMMAND_TIMED_OUT':
    'The service was not ready in time. Check the launch log and readiness condition.',
  'error.MAIN_WORKSPACE_CANNOT_BE_ARCHIVED': 'The default workspace cannot be archived.',
  'error.MAIN_WORKSPACE_HAS_UNCOMMITTED_CHANGES':
    'The default workspace has uncommitted changes and cannot switch branches.',
  'error.NOT_GIT_REPOSITORY': 'The current project is not a Git repository.',
  'error.PROJECT_NOT_FOUND': 'The project does not exist. Add it again.',
  'error.PROJECT_NOT_REMEMBERED': 'The project is not in the recent projects list. Add it again.',
  'error.WORKSPACE_EXTERNAL_OPEN_FAILED': 'The system could not open this workspace.',
  'error.WORKSPACE_FILE_UNAVAILABLE': 'This file or folder is no longer accessible.',
  'error.WORKSPACE_GIT_UNAVAILABLE': 'Could not read changes from this Git repository.',
  'error.WORKSPACE_GIT_HISTORY_INCOMPLETE':
    'The parent commit is missing locally. Fetch more history and retry.',
  'error.WORKSPACE_FILE_EDIT_TOO_LARGE':
    'The edited file exceeds the 512 KiB limit. Shorten the draft to save it.',
  'error.WORKSPACE_FILE_SAVE_FAILED': 'Couldn’t write this file. Your edits are still here.',
  'error.WORKSPACE_FILE_DRAFT_BLOCKS_ARCHIVE':
    '“{path}” has unsaved edits. Return to that workspace to save or discard them, then try again.',
  'error.WORKSPACE_OPEN_TARGET_UNAVAILABLE': 'VS Code is unavailable. Open the folder instead.',
  'error.QUICK_EXECUTION_SLOT_INVALID': 'The quick slot number is invalid.',
  'error.QUICK_EXECUTION_BAR_FULL': 'The quick execution bar is full. Clear a slot first.',
  'error.QUICK_EXECUTION_TARGET_INVALID': 'This object does not satisfy quick execution semantics.',
  'error.QUICK_EXECUTION_TARGET_NOT_FOUND': 'The quick execution target no longer exists.',
  'error.RUN_SCOPE_STALE': 'The project or workspace changed. Refresh and start again.',
  'error.RUN_START_BLOCKED': 'The runtime is cleaning up or has changed. Try again shortly.',
  'error.SERVICE_ENDPOINT_NOT_OPENABLE':
    'This service address has expired or cannot be opened directly.',
  'error.SERVICE_LISTENER_OWNERSHIP_MISMATCH':
    'Another process is listening on the service port. Edit the port settings and retry.',
  'error.SERVICE_LISTENER_OWNERSHIP_UNVERIFIED':
    'The service port listener could not be verified, so this run was stopped.',
  'error.SERVICE_PORT_ALLOCATION_EXHAUSTED':
    'No available port could be assigned. Edit the port settings and retry.',
  'error.SERVICE_PORT_CLEANUP_FAILED':
    'The service stopped, but port cleanup did not complete. Try again later.',
  'error.SERVICE_PORT_FIXED_CONFLICT':
    'The fixed port is busy. Locate the service using it or edit the port settings.',
  'error.SERVICE_PORT_MANAGEMENT_UNSUPPORTED':
    'Managed ports are unavailable in this environment. Use a supported runtime.',
  'error.TERMINAL_CONNECTION_DUPLICATE': 'This terminal dependency already exists.',
  'error.TERMINAL_CONNECTION_INVALID': 'A terminal cannot connect to itself.',
  'error.TERMINAL_CONNECTION_SCOPE_MISMATCH':
    'Connections cannot cross group boundaries. Move the complete workflow together.',
  'error.TERMINAL_SCOPE_MOVE_STALE': 'The workflow changed spaces. Try the move again.',
  'error.TERMINAL_EXECUTION_CONFIG_INVALID':
    'The terminal execution settings are invalid. Check exit codes, timeouts, and readiness conditions.',
  'error.TERMINAL_SHELL_UNSUPPORTED':
    'This shell does not support workflow commands. Use zsh, bash, sh, fish, or PowerShell.',
  'error.TERMINAL_WORKFLOW_COMMAND_MISSING':
    'Every terminal in the workflow needs a launch command.',
  'error.TERMINAL_WORKFLOW_CYCLE': 'This dependency would create a cycle and cannot be connected.',
  'error.TERMINAL_WORKFLOW_EMPTY': 'There are no terminal commands to run.',
  'error.TERMINAL_WORKFLOW_SCOPE_CONFLICT':
    'Some terminals already belong to a running workflow. Stop that run first.',
  'error.TODO_CHANGED': 'A selected task changed. Review the list before merging again.',
  'error.UNEXPECTED_ERROR': 'The action failed. Try again later.'
} as const satisfies { readonly [Key in keyof typeof zhCNErrorsMessages]: string }
