import { fireEvent, render, screen } from '@testing-library/react'

import { AgentMcpCapabilityToggle } from '../../../../src/contexts/agent/presentation/components/AgentMcpCapabilityToggle'

describe('Agent CleanCode MCP capability toggle', () => {
  it.each([true, false])('only toggles from the switch itself when enabled is %s', (enabled) => {
    const onChange = vi.fn()
    const { container } = render(
      <AgentMcpCapabilityToggle
        enabled={enabled}
        onChange={onChange}
        pending={false}
        status="ready"
      />
    )

    fireEvent.click(screen.getByText('CleanCode MCP'))
    fireEvent.click(container.querySelector('.agent-mcp-capability__icon')!)
    if (enabled) fireEvent.click(container.querySelector('.agent-mcp-capability__status-dot')!)
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('switch', { name: 'CleanCode MCP', checked: enabled }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith(!enabled)
  })

  it('shows the named MCP capability as an accessible switch with complete scope guidance', async () => {
    const onChange = vi.fn()
    const { container } = render(
      <AgentMcpCapabilityToggle enabled onChange={onChange} pending={false} />
    )

    const toggle = screen.getByRole('switch', { name: 'CleanCode MCP' })
    const icon = container.querySelector('.agent-mcp-capability__icon')

    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('CleanCode MCP')).toBeInTheDocument()
    expect(icon).toHaveAttribute('viewBox', '0 0 195 195')
    expect(icon).toHaveAttribute('stroke', 'currentColor')
    expect(icon?.querySelectorAll('path')).toHaveLength(3)
    expect(icon?.querySelector('circle')).toBeNull()
    fireEvent.keyDown(document, { key: 'Tab' })
    fireEvent.focus(toggle)
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('设置中开启的画布、TODO 和协作工具')
    expect(tooltip).toHaveTextContent('当前终端和对话会保留')
    expect(tooltip).toHaveTextContent('删除终端或合并待办仍需 CleanCode 审批')

    fireEvent.click(toggle)
    expect(onChange).toHaveBeenCalledWith(false)
  })

  it('prevents duplicate switching while the permission update is pending', () => {
    const onChange = vi.fn()
    render(<AgentMcpCapabilityToggle enabled onChange={onChange} pending />)

    const toggle = screen.getByRole('switch', { name: 'CleanCode MCP' })
    expect(toggle).toBeDisabled()
    fireEvent.click(toggle)
    expect(onChange).not.toHaveBeenCalled()
  })

  it.each(['degraded', 'unavailable'] as const)(
    'offers a separate reconnect action when an enabled MCP is %s',
    (status) => {
      const onChange = vi.fn()
      const onReconnect = vi.fn()
      render(
        <AgentMcpCapabilityToggle
          enabled
          onChange={onChange}
          onReconnect={onReconnect}
          pending={false}
          status={status}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: '重新连接 CleanCode MCP' }))
      expect(onReconnect).toHaveBeenCalledOnce()
      expect(onChange).not.toHaveBeenCalled()
    }
  )

  it.each(['ready', 'connecting', null] as const)(
    'hides reconnect when an enabled MCP is %s',
    (status) => {
      render(
        <AgentMcpCapabilityToggle
          enabled
          onChange={vi.fn()}
          onReconnect={vi.fn()}
          pending={false}
          status={status}
        />
      )

      expect(screen.queryByRole('button', { name: '重新连接 CleanCode MCP' })).toBeNull()
    }
  )

  it.each(['degraded', 'unavailable'] as const)(
    'hides reconnect when a %s MCP is disabled or recovery is unsupported',
    (status) => {
      const { rerender } = render(
        <AgentMcpCapabilityToggle
          enabled={false}
          onChange={vi.fn()}
          onReconnect={vi.fn()}
          pending={false}
          status={status}
        />
      )

      expect(screen.queryByRole('button', { name: '重新连接 CleanCode MCP' })).toBeNull()

      rerender(
        <AgentMcpCapabilityToggle enabled onChange={vi.fn()} pending={false} status={status} />
      )

      expect(screen.queryByRole('button', { name: '重新连接 CleanCode MCP' })).toBeNull()
    }
  )

  it('disables reconnect while a recovery request is pending', () => {
    const onReconnect = vi.fn()
    render(
      <AgentMcpCapabilityToggle
        enabled
        onChange={vi.fn()}
        onReconnect={onReconnect}
        pending
        status="degraded"
      />
    )

    const reconnect = screen.getByRole('button', { name: '重新连接 CleanCode MCP' })
    expect(reconnect).toBeDisabled()
    fireEvent.click(reconnect)
    expect(onReconnect).not.toHaveBeenCalled()
  })

  it.each([
    ['ready', 'ready'],
    ['initializing', 'connecting'],
    ['degraded', 'degraded'],
    ['failed', 'unavailable']
  ] as const)('shows the %s runtime as a %s status dot', (_runtimeStatus, status) => {
    const { container } = render(
      <AgentMcpCapabilityToggle enabled onChange={vi.fn()} pending={false} status={status} />
    )

    expect(container.querySelector('.agent-mcp-capability__status-dot')).toHaveAttribute(
      'data-state',
      status
    )
  })

  it.each([
    ['disabled', 'ready'],
    ['unsupported', null]
  ] as const)(
    'keeps the MCP status dot hidden when runtime status is %s',
    (_runtimeStatus, status) => {
      const { container } = render(
        <AgentMcpCapabilityToggle
          enabled={false}
          onChange={vi.fn()}
          pending={false}
          status={status}
        />
      )

      expect(container.querySelector('.agent-mcp-capability__status-dot')).toBeNull()
    }
  )
})
