import { createAgentMcpConfiguration } from '../../../../src/contexts/agent/application/dto/AgentMcpConfiguration'
import { describeCanvasAction } from '../../../../src/contexts/agent/application/dto/AgentCanvasMcpCatalog'

describe('progressive CleanCode MCP instructions', () => {
  it('keeps the launch hint short and independent of mutable category settings', () => {
    const all = createAgentMcpConfiguration()
    const off = createAgentMcpConfiguration(undefined, false)
    expect(all.developerInstructions).toBe(off.developerInstructions)
    expect(all.developerInstructions.length).toBeLessThan(500)
    expect(all.developerInstructions).toContain('Provider files and shell')
    expect(all.developerInstructions).toContain('diagram')
    expect(all.instructions).toContain('create_diagram')
    expect(all.developerInstructions).not.toContain('create_terminal_workflow')
    expect(all.instructions).toContain('CleanCode UI approval')
    expect(all.instructions.length).toBeLessThan(900)
    expect(off.instructions).toBe(all.instructions)
    expect(off.instructions).toContain('cleancode://mcp/access')
  })
  it('returns exact action schemas and type-specific rules only on demand', () => {
    const info = describeCanvasAction({ action: 'create_terminal_workflow' })
    expect(info).toMatchObject({
      tool: 'canvas_create',
      inputSchema: { required: ['terminals', 'connections'] }
    })
    expect(describeCanvasAction({ type: 'terminal-group' })).toMatchObject({
      rules: expect.stringContaining('must not cross combination boundaries')
    })
    expect(describeCanvasAction({ action: 'send_agent_message' })).toBeUndefined()
  })
})
