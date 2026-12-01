import { requiresAgentToolApproval } from '../../domain/policies/AgentToolApprovalPolicy'
import { failedToolResultSchema, canceledToolResultSchema } from './AgentToolProtocolSchemas'
import type { AgentTodoInputs } from '../ports/AgentTodoToolPort'
import type { AgentToolDefinition } from './AgentToolDefinition'
import {
  objectSchema,
  type AgentToolJsonSchema,
  type AgentToolObjectJsonSchema
} from './AgentToolJsonSchema'

const names = ['create', 'update', 'reorder', 'merge'] as const
export function todoEditOperation(value: unknown) {
  return names.find((name) => name === value)
}
const oneOf = (values: readonly string[]) => ({ oneOf: values.map((value) => ({ const: value })) })
const status = oneOf(['todo', 'active', 'done'])
const id = {
  type: 'string',
  pattern: '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
} as const
const revision = { type: 'integer', minimum: 1 } as const
const string = { type: 'string' } as const
const fields = {
  branchName: string,
  text: string,
  note: string,
  status,
  links: { type: 'array', items: string, uniqueItems: true }
} as const
const ref = objectSchema({ id, revision }, ['id', 'revision'])
const rows = (items: AgentToolJsonSchema, minItems = 1): AgentToolJsonSchema => ({
  type: 'array',
  items,
  minItems
})
const batch = (items: AgentToolJsonSchema) => objectSchema({ items: rows(items) }, ['items'])
const listFields = {
  status: oneOf(['unfinished', 'all', 'todo', 'active', 'done']),
  offset: { type: 'integer', minimum: 0 },
  limit: { type: 'integer', minimum: 1, maximum: 100 }
} as const
const inspectModes = [
  objectSchema(listFields),
  objectSchema({ id, includeBranchName: { type: 'boolean' } }, ['id'])
]
const inspectSchema: AgentToolObjectJsonSchema = {
  type: 'object',
  oneOf: inspectModes
}
const schemas = {
  todo_inspect: inspectSchema,
  todo_create: batch(objectSchema({ ...fields, id }, ['text'])),
  todo_update: batch(objectSchema({ id, revision, ...fields }, ['id', 'revision'])),
  todo_reorder: objectSchema({ status, items: rows(ref, 2) }, ['status', 'items']),
  todo_merge: objectSchema({ items: rows(ref, 2), text: string, note: string }, ['items'])
} satisfies Record<keyof AgentTodoInputs, AgentToolObjectJsonSchema>
const descriptions = {
  todo_inspect:
    'List unfinished TODO rows in display order. Filter by status, paginate, or supply id for notes, links and image IDs. Set includeBranchName on a detail request to read its workspace branch name.',
  todo_create:
    'Add one or more TODO rows atomically. Each item has a title (text) and optional note, links, status and workspace branchName. Supply stable UUIDs to retry a creation safely.',
  todo_update:
    'Edit just the supplied fields of existing rows in one transaction. Read each current revision first. Set branchName to an empty string to clear it.',
  todo_reorder:
    'Place selected rows of one status in the supplied order, preserving other rows in their slots.',
  todo_merge:
    'Merge two or more rows into the first after CleanCode approval. Source notes, links and images are retained. Suggesting a grouping only requires inspection.'
} as const
const summaryRow = objectSchema(
  {
    id,
    revision,
    status,
    text: string,
    note: string,
    branchName: string,
    links: rows(string, 0),
    images: rows(id, 0),
    mergedFrom: rows(id, 0),
    createdAt: { type: 'number' },
    completedAt: { oneOf: [{ type: 'number' }, { type: 'null' }] }
  },
  ['id', 'revision', 'text', 'status']
)
const completed = objectSchema(
  {
    graphChanged: { const: false },
    status: { const: 'completed' },
    toolCallId: string,
    output: objectSchema(
      {
        type: { const: 'todos' },
        items: rows(summaryRow, 0),
        total: { type: 'integer' },
        nextOffset: { type: 'integer' }
      },
      ['type', 'items']
    )
  },
  ['graphChanged', 'output', 'status', 'toolCallId']
)
export const agentTodoToolDefinitions: readonly AgentToolDefinition[] = (
  Object.keys(schemas) as (keyof AgentTodoInputs)[]
).map((name) => ({
  name,
  description: descriptions[name],
  inputSchema: schemas[name],
  outputSchema: {
    type: 'object',
    oneOf: [
      completed,
      failedToolResultSchema(),
      ...(requiresAgentToolApproval(name) ? [canceledToolResultSchema()] : [])
    ]
  },
  requiresApproval: requiresAgentToolApproval(name),
  annotations: {
    readOnlyHint: name === 'todo_inspect',
    destructiveHint: name === 'todo_merge',
    openWorldHint: false
  }
}))
export function describeTodoEdit(operation: (typeof names)[number]) {
  const key = `todo_${operation}` as const
  return { operation, description: descriptions[key], inputSchema: schemas[key] }
}
export const todoMcpDefinitions = [
  {
    name: 'todo_inspect',
    description:
      'Read the TODO list for the current project, shared across its workspaces. By default returns unfinished titles and revisions. Use id for detail and optionally includeBranchName=true for its workspace branch name. Use action=describe with operation for edit parameters.',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      oneOf: [
        ...inspectModes,
        objectSchema({ action: { const: 'describe' }, operation: oneOf(names) }, [
          'action',
          'operation'
        ])
      ]
    }
  },
  {
    name: 'todo_edit',
    description:
      'Create, edit, reorder or merge TODO rows in the current project. Get the exact input with todo_inspect action=describe.\n\n' +
      '假设执行 Agent 只能看到这张卡。每条任务写清要改什么、完成后应看到什么结果。只在理解这项任务需要时，补充条件、约束或参考资料。',
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    inputSchema: objectSchema(
      { action: oneOf(names), input: { type: 'object', additionalProperties: true } },
      ['action', 'input']
    )
  }
] as const
