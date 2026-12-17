import { canvasExecutionSemanticInstructions } from '../../../../shared-kernel/domain/policies/CanvasExecutionSemantics'

export const agentMcpLaunchInstructions =
  'CleanCode MCP provides optional canvas tools (including diagrams), TODO and collaboration tools. Use Provider files and shell for code work under existing permissions. If tools disappear, read the cleancode://mcp/access resource or tools/list metadata cleancode.dev/access for the current Agent switch and category settings.'

// Clients can retain discovery instructions for the lifetime of a conversation.
export const cleancodeMcpInstructions =
  'Read cleancode://mcp/access or tools/list metadata cleancode.dev/access for current permissions. Discover available tools with tools/list and load action details on demand. For explanatory diagrams, use canvas_create action=create_diagram. Choose the kind from the full user question, honoring any requested view. Load canvas_inspect describe for create_diagram to match intent and notation. Inspect and revise existing diagrams with inspect_diagram and update_diagram. Deleting a terminal or merging TODOs requires CleanCode UI approval.'

export const canvasAuthoringInstructions = [
  canvasExecutionSemanticInstructions,
  'Read missing workspace facts with canvas_inspect action=inspect_graph and reuse recent snapshots. Get exact parameters with describe. Use ordinary Provider tools for repository work.',
  'For diagrams use create_diagram. Use one canvas_create call per request for execution units. Choose create_block for a blank terminal, create_terminal for one configured terminal, create_terminal_workflow for one complete connected workflow, or create_terminal_set for independent execution units. Use real repository-supported stages. Include terminalGroup only when explicitly requested. For existing nodes create an empty group and move the complete workflow into it.',
  'For services in parallel worktrees choose preferred with a conventional port or auto. Verify that the launch command reads the environment variable or supports the {port} argument. Reserve fixed for an immutable port contract. Readiness uses the actual allocated port.',
  'Workflow plans preview authoring. Canvas tools cannot start a workflow. Use canvas_remove to delete a terminal, dissolve a group or disconnect a dependency. Only terminal deletion requires CleanCode UI approval.'
].join('\n')
