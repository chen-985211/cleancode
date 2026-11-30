import { canvasExecutionSemanticInstructions } from '../../../../shared-kernel/domain/policies/CanvasExecutionSemantics'
import type { AgentToolCategories } from '../../domain/value-objects/AgentToolCategories'

export const agentMcpLaunchInstructions =
  'CleanCode MCP provides optional canvas and collaboration tools. Use Provider files and shell for code work under existing permissions. If tools disappear, read the cleancode://mcp/access resource or tools/list metadata cleancode.dev/access for the current Agent switch and category settings.'

export function createCleancodeMcpInstructions(categories: AgentToolCategories): string {
  const parts = []
  if (categories.canvas)
    parts.push(
      'For canvas tasks, inspect missing graph facts with canvas_inspect. Read a type, node or action schema on demand. Submit a connected workflow atomically using canvas_create action=create_terminal_workflow. Use a visual group only when requested. Submit destructive actions for CleanCode UI approval. A workflow plan is a preview; canvas tools cannot start it.'
    )
  if (categories.collaboration)
    parts.push(
      'Use list_agents and list_agent_providers for discovery. For asynchronous collaboration use a unique messageId per task and replyToMessageId for replies. On an inbox reminder read wait_agent_message with timeoutMs 0, acknowledge each message and stop on empty. Notify the peer who needs the result.'
    )
  return parts.join('\n') || 'Both CleanCode tool categories are disabled in settings.'
}

export const cleancodeMcpInstructions = createCleancodeMcpInstructions({
  canvas: true,
  collaboration: true
})

export const canvasAuthoringInstructions = [
  canvasExecutionSemanticInstructions,
  'Read missing workspace facts with canvas_inspect action=inspect_graph and reuse recent snapshots. Get exact parameters with describe. Use ordinary Provider tools for repository work.',
  'Use one canvas_create call per request. Choose create_block for a blank terminal, create_terminal for one configured terminal, create_terminal_workflow for one complete connected workflow, or create_terminal_set for independent execution units. Use real repository-supported stages. Include terminalGroup only when explicitly requested. For existing nodes create an empty group and move the complete workflow into it.',
  'For services in parallel worktrees choose preferred with a conventional port or auto. Verify that the launch command reads the environment variable or supports the {port} argument. Reserve fixed for an immutable port contract. Readiness uses the actual allocated port.',
  'Workflow plans preview authoring. Canvas tools cannot start a workflow. Submit delete, dissolve and disconnect actions through canvas_remove for CleanCode UI approval.'
].join('\n')
