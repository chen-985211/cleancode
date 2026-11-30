import { canvasExecutionSemanticInstructions } from '../../../../shared-kernel/domain/policies/CanvasExecutionSemantics'

export const agentMcpLaunchInstructions =
  'CleanCode MCP provides optional canvas and collaboration tools. Use Provider files and shell for code work under existing permissions. If tools disappear, read the cleancode://mcp/access resource or tools/list metadata cleancode.dev/access for the current Agent switch and category settings.'

// Clients can retain discovery instructions for the lifetime of a conversation.
export const cleancodeMcpInstructions =
  'Read cleancode://mcp/access or tools/list metadata cleancode.dev/access for current permissions. Discover available tools with tools/list and load action details on demand. Destructive canvas actions require CleanCode UI approval.'

export const canvasAuthoringInstructions = [
  canvasExecutionSemanticInstructions,
  'Read missing workspace facts with canvas_inspect action=inspect_graph and reuse recent snapshots. Get exact parameters with describe. Use ordinary Provider tools for repository work.',
  'Use one canvas_create call per request. Choose create_block for a blank terminal, create_terminal for one configured terminal, create_terminal_workflow for one complete connected workflow, or create_terminal_set for independent execution units. Use real repository-supported stages. Include terminalGroup only when explicitly requested. For existing nodes create an empty group and move the complete workflow into it.',
  'For services in parallel worktrees choose preferred with a conventional port or auto. Verify that the launch command reads the environment variable or supports the {port} argument. Reserve fixed for an immutable port contract. Readiness uses the actual allocated port.',
  'Workflow plans preview authoring. Canvas tools cannot start a workflow. Submit delete, dissolve and disconnect actions through canvas_remove for CleanCode UI approval.'
].join('\n')
