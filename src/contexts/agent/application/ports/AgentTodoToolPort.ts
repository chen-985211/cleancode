import type {
  InspectTodosInput,
  CreateTodosInput,
  UpdateTodosInput,
  ReorderTodosInput,
  MergeTodosInput,
  TodoMergePreviewRow,
  TodoToolResult
} from '../../../todo/application/TodoTools'

export interface AgentTodoInputs {
  todo_inspect: InspectTodosInput
  todo_create: CreateTodosInput
  todo_update: UpdateTodosInput
  todo_reorder: ReorderTodosInput
  todo_merge: MergeTodosInput
}
export type AgentTodoPreviewRows = readonly TodoMergePreviewRow[]
export type AgentTodoOutput = TodoToolResult
export interface AgentTodoToolPort {
  inspect(
    projectId: string,
    input: InspectTodosInput,
    permission?: AbortSignal
  ): Promise<AgentTodoOutput>
  create(
    projectId: string,
    input: CreateTodosInput,
    permission?: AbortSignal
  ): Promise<AgentTodoOutput>
  update(
    projectId: string,
    input: UpdateTodosInput,
    permission?: AbortSignal
  ): Promise<AgentTodoOutput>
  reorder(
    projectId: string,
    input: ReorderTodosInput,
    permission?: AbortSignal
  ): Promise<AgentTodoOutput>
  merge(
    projectId: string,
    input: MergeTodosInput,
    permission?: AbortSignal
  ): Promise<AgentTodoOutput>
  previewMerge(
    projectId: string,
    input: MergeTodosInput
  ): Promise<{ text: string; rows: AgentTodoPreviewRows }>
}
