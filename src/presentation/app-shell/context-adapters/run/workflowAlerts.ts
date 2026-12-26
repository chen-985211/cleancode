import type { WorkflowRunSnapshot } from '../../../../contexts/run/application/dto/WorkflowRunSnapshot'
export function workflowAlert(run: WorkflowRunSnapshot) {
  if (run.status === 'succeeded') return 'succeeded'
  if (run.status === 'failed')
    return run.nodes.some(
      (node) => node.status === 'failed' && node.executionConfig.mode === 'service'
    )
      ? 'service'
      : 'failed'
  return null
}
