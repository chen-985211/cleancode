import { relative } from 'node:path'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

import { assignTestShards, testShardDurations } from './testShardAssignment'

export class TestShardSequencer extends BaseSequencer {
  async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const shard = this.ctx.config.shard
    if (!shard || shard.count === 1 || files.length === 0) return files
    const platform =
      process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux'
    const identities = files.map((file) =>
      relative(this.ctx.config.root, file.moduleId).replaceAll('\\', '/')
    )
    const durations = testShardDurations(identities, platform)
    if (!durations) return super.shard(files)
    const assignments = assignTestShards(identities, durations, shard.count)
    const selected = new Set(assignments[shard.index - 1])
    return files.filter((_, index) => selected.has(identities[index]!))
  }
}
