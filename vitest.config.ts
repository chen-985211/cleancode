import { defineConfig } from 'vitest/config'

import { TestShardSequencer } from './tests/support/testShardSequencer'

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    sequence: { sequencer: TestShardSequencer },
    include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx'],
    setupFiles: ['./tests/support/vitest.setup.ts']
  }
})
