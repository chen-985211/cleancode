import {
  diagramKinds,
  edgeVariants,
  timeBases,
  diagramRelations,
  cardinalities,
  fieldKeys,
  diagramShapes,
  diagramStates,
  diagramIdPattern,
  elementIdPattern
} from '../../../canvas-diagram/application/CanvasDiagrams'
import { requiresAgentToolApproval } from '../../domain/policies/AgentToolApprovalPolicy'
import { objectSchema } from './AgentToolJsonSchema'
import type { AgentToolDefinition } from './AgentToolDefinition'
import { failedToolResultSchema } from './AgentToolProtocolSchemas'
import { diagramSelectionGuide } from './AgentDiagramSelection'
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
    timing: {
      ...objectSchema(
        {
          startMs: { type: 'number', minimum: 0 },
          durationMs: { type: 'number', minimum: 0 },
          basis: choose(timeBases)
        },
        ['startMs', 'basis']
      ),
      description:
        'Relative milliseconds from the same origin. Use measured only for actual observations. Mark examples illustrative. Omit unknown times.'
    },
    subtitle: {
      ...text,
      description: 'Optional secondary line for architecture and sequence cards (96 characters).'
    },
    tag: { ...text, description: 'Short technology or protocol tag (32 characters).' },
    fields: {
      type: 'array',
      items: objectSchema({ name: text, type: text, key: choose(fieldKeys) }, ['name']),
      description:
        'Up to 32 table columns or class attributes. Name and type each up to 96 characters.'
    },
    methods: {
      type: 'array',
      items: text,
      description: 'Up to 32 class signatures of up to 140 characters each.'
    },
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
const edge = objectSchema(
  {
    from: ref,
    to: ref,
    label: text,
    status,
    relation: choose(diagramRelations),
    variant: {
      ...choose(edgeVariants),
      description: 'Mark primary steps in reading order, async delivery or a return path.'
    },
    fromCardinality: choose(cardinalities),
    toCardinality: choose(cardinalities)
  },
  ['from', 'to']
)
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
const detail = objectSchema(
  { type: { const: 'diagram' }, diagram: doc, layoutIssues: { type: 'array', items: text } },
  ['type', 'diagram']
)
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
  diagramSelectionGuide +
  '\n' +
  'Draw explanatory diagrams with canvas_create action=create_diagram. Review returned layoutIssues and adjust affected labels or split dense subsystems into child views. Use variant=primary on the main architecture path and return or async on side paths. Start with one clear path, typically 3–6 shapes. Pick semantic shapes, group related components, use short verb labels for links and move detail into notes and child views. Use 1–80 nodes and up to 160 edges. Limits: title 140, node label 96, note 480, group 48, link label 64 characters. Use status=implemented for verified code with source, proposed for design ideas. Omit status for general concepts. Verify workspace paths and 1-based lines. Supply lines when a symbol occurs more than once. Sequence edges follow array order. Use parentId for drill-down. IDs are stable, positions automatic. Never use executable terminals as illustrations. ' +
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
    inputSchema: objectSchema(
      {
        ...content,
        question: {
          ...text,
          description:
            'Optional short, non-sensitive user question for automatic selection if kind is omitted. Never saved. Prefer choosing kind yourself using the whole conversation.'
        }
      },
      ['title', 'nodes']
    ),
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
      'Keep the current kind unless the user asks to change the view. When switching, use describe for create_diagram to check the target notation and adapt the nodes and edges. Use the latest inspect_diagram revision. Upsert complete nodes by id; omitted nodes remain. removeNodeIds removes nodes and incident edges. If supplied, edges replaces all edges including those in other views. Preserve original IDs, references and unrelated views. ' +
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
