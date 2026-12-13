import {
  diagramKinds,
  diagramShapes,
  diagramStates,
  diagramIdPattern,
  elementIdPattern
} from '../../../canvas-diagram/application/CanvasDiagrams'
import { requiresAgentToolApproval } from '../../domain/policies/AgentToolApprovalPolicy'
import { objectSchema } from './AgentToolJsonSchema'
import type { AgentToolDefinition } from './AgentToolDefinition'
import { failedToolResultSchema } from './AgentToolProtocolSchemas'
const text = { type: 'string', minLength: 1 } as const
const positive = { type: 'integer', minimum: 1 } as const
const choose = (values: readonly string[]) => ({ oneOf: values.map((value) => ({ const: value })) })
const id = { ...text, pattern: diagramIdPattern }
const ref = { ...text, pattern: elementIdPattern }
const status = choose(diagramStates)
const node = objectSchema(
  {
    id: ref,
    label: text,
    shape: choose(diagramShapes),
    note: text,
    group: text,
    status,
    parentId: {
      ...ref,
      description: 'Child of a module, shown when expanded. Link only siblings.'
    },
    source: objectSchema(
      {
        path: { ...text, description: 'Workspace-relative path, using /.' },
        symbol: text,
        line: positive,
        endLine: positive,
        focus: {
          ...objectSchema({ line: positive, endLine: positive }, ['line']),
          description:
            'Optional key implementation lines inside source.line..source.endLine, inclusive and 1-based. Omit focus.endLine for one line. Keep the symbol in the enclosing range.'
        }
      },
      ['path']
    )
  },
  ['id', 'label']
)
const edge = objectSchema({ from: ref, to: ref, label: text, status }, ['from', 'to'])
const content = {
  title: text,
  kind: choose(diagramKinds),
  nodes: { type: 'array', items: node, minItems: 1 },
  edges: { type: 'array', items: edge }
} as const
const doc = objectSchema(
  {
    ...content,
    id,
    revision: positive,
    agentId: text,
    position: objectSchema({ x: { type: 'number' }, y: { type: 'number' } }, ['x', 'y'])
  },
  ['title', 'nodes', 'edges', 'id', 'revision', 'agentId', 'position']
)
const item = objectSchema({ id, title: text, revision: positive }, ['id', 'title', 'revision'])
const detail = objectSchema({ type: { const: 'diagram' }, diagram: doc }, ['type', 'diagram'])
const list = objectSchema(
  {
    type: { const: 'diagrams' },
    items: { type: 'array', items: item },
    unreadableCount: { type: 'integer', minimum: 0 }
  },
  ['type', 'items', 'unreadableCount']
)
const sourceGuidance =
  'Read the current file before linking code. Use source.line and endLine for the enclosing function and source.focus for the few lines that implement this node. Example source {"path":"src/store.ts","symbol":"save","line":11,"endLine":61,"focus":{"line":52,"endLine":56}}. Omit focus if uncertain.'
export const diagramInstructions =
  'Draw explanatory diagrams with canvas_create action=create_diagram. Start with one clear path, typically 3–6 shapes. Pick semantic shapes, group related components, use short verb labels for links and move detail into notes and child views. Use 1–80 nodes and up to 160 edges. Limits: title 140, node label 96, note 480, group 48, link label 64 characters. Use status=implemented for verified code with source, proposed for design ideas. Omit status for general concepts. Verify workspace paths and 1-based lines. Supply lines when a symbol occurs more than once. Sequence edges follow array order. Use parentId for drill-down. IDs are stable, positions automatic. Never use executable terminals as illustrations. ' +
  sourceGuidance
const definitions = [
  {
    name: 'inspect_diagram',
    inputSchema: objectSchema({ id }),
    description:
      'List diagram IDs, titles and revisions in this workspace. Supply id to read the full diagram.'
  },
  {
    name: 'create_diagram',
    inputSchema: objectSchema(content, ['title', 'nodes']),
    description: diagramInstructions
  },
  {
    name: 'update_diagram',
    inputSchema: objectSchema(
      {
        ...content,
        id,
        revision: positive,
        removeNodeIds: { type: 'array', items: ref, uniqueItems: true }
      },
      ['id', 'revision']
    ),
    description:
      'Use the latest inspect_diagram revision. Upsert complete nodes by id; omitted nodes remain. removeNodeIds removes nodes and incident edges. If supplied, edges replaces all edges including those in other views. Preserve original IDs, references and unrelated views. ' +
      sourceGuidance
  }
] as const

export const agentDiagramToolDefinitions: readonly AgentToolDefinition[] = definitions.map(
  ({ name, inputSchema, description }) => ({
    name,
    description,
    inputSchema,
    requiresApproval: requiresAgentToolApproval(name),
    annotations: {
      readOnlyHint: name === 'inspect_diagram',
      destructiveHint: false,
      openWorldHint: false
    },
    outputSchema: {
      type: 'object',
      oneOf: [
        objectSchema(
          {
            status: { const: 'completed' },
            toolCallId: text,
            graphChanged: { const: false },
            output: name === 'inspect_diagram' ? { oneOf: [detail, list] } : detail
          },
          ['status', 'toolCallId', 'graphChanged', 'output']
        ),
        failedToolResultSchema()
      ]
    }
  })
)
