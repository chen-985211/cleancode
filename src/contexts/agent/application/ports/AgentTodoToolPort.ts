import type {
  InspectTodosInput,
  CreateTodosInput,
  UpdateTodosInput,
  ReorderTodosInput,
  MergeTodosInput,
  TodoToolResult
} from '../../../todo/application/TodoTools'

export interface AgentTodoInputs {
  todo_inspect: InspectTodosInput
  todo_create: CreateTodosInput
  todo_update: UpdateTodosInput
  todo_reorder: ReorderTodosInput
  todo_merge: MergeTodosInput
}
export type AgentTodoOutput = TodoToolResult
export interface AgentTodoToolPort {
  inspect(input: InspectTodosInput, permission?: AbortSignal): Promise<AgentTodoOutput>
  create(input: CreateTodosInput, permission?: AbortSignal): Promise<AgentTodoOutput>
  update(input: UpdateTodosInput, permission?: AbortSignal): Promise<AgentTodoOutput>
  reorder(input: ReorderTodosInput, permission?: AbortSignal): Promise<AgentTodoOutput>
  merge(input: MergeTodosInput, permission?: AbortSignal): Promise<AgentTodoOutput>
  previewMerge(
    input: MergeTodosInput
  ): Promise<{ text: string; rows: { id: string; text: string }[] }>
}
