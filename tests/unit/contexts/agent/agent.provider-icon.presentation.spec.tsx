import { render } from '@testing-library/react'

import { AgentProviderIcon } from '../../../../src/contexts/agent/presentation/components/AgentProviderIcon'
import type { AgentProviderIcon as AgentProviderIconDescriptor } from '../../../../src/contexts/agent/application/ports/AgentProviderContribution'

describe('Agent Provider icon', () => {
  it('uses the decorative Agent spark when the provider has no brand icon', () => {
    const { container } = render(<AgentProviderIcon icon={null} />)
    const icon = container.querySelector('svg.agent-provider-icon')
    expect(icon).toHaveAttribute('data-icon-glyph', 'agent-spark')
    expect(icon).toHaveAttribute('aria-hidden', 'true')
  })

  it('renders a bundled raster brand asset without converting it into a generic glyph', () => {
    const icon = {
      imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      imageType: 'png'
    } as const satisfies AgentProviderIconDescriptor

    const { container } = render(<AgentProviderIcon icon={icon} />)

    expect(container.querySelector('svg')).not.toBeInTheDocument()
    expect(container.querySelector('img')).toHaveAttribute('src', icon.imageDataUrl)
    expect(container.querySelector('img')).toHaveAttribute('draggable', 'false')
  })
})
