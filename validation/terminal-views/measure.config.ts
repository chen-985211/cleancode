import { defineConfig } from 'vitest/config'
import config from '../../vitest.e2e.config'

export default defineConfig({
  test: {
    ...config.test,
    include: ['validation/terminal-views/measure.spec.ts'],
    reporters: ['default'],
    outputFile: undefined,
    retry: 0,
    fileParallelism: false
  }
})
