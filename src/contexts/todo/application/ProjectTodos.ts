import { updateTodoList, type TodoDraft, type TodoItem } from '../domain/ProjectTodoList'

export interface TodoImage {
  id: string
  data: string
}
export function parseTodoImageData(value: unknown) {
  if (typeof value !== 'string') return null
  const match = /^data:image\/(png|jpeg|webp|gif|avif|bmp);base64,([a-z\d+/]+=*)$/i.exec(value)
  return match ? { extension: match[1]!.toLowerCase(), base64: match[2]! } : null
}
export interface TodoAgentContent {
  readonly title: string
  readonly note: string
  readonly links: readonly string[]
  readonly imagePaths: readonly string[]
}
export interface TodoAgentPreparation extends TodoAgentContent {
  readonly imagesForPng?: readonly TodoImage[]
}
export interface TodoRepository {
  list(projectId: string): Promise<TodoItem[]>
  prepareForAgent(
    projectId: string,
    id: string,
    pngImages?: readonly TodoImage[]
  ): Promise<TodoAgentPreparation>
  image(projectId: string, id: string): Promise<string>
  change(
    projectId: string,
    images: TodoImage[],
    apply: (items: TodoItem[]) => TodoItem[]
  ): Promise<void>
}
export class ProjectTodos {
  constructor(private readonly repository: TodoRepository) {}
  list(projectId: string) {
    return this.repository.list(projectId)
  }
  prepareForAgent(projectId: string, id: string, pngImages?: readonly TodoImage[]) {
    return this.repository.prepareForAgent(projectId, id, pngImages)
  }
  image(projectId: string, id: string) {
    return this.repository.image(projectId, id)
  }
  save(projectId: string, changes: TodoDraft | TodoDraft[], images: TodoImage[] = []) {
    return this.repository.change(projectId, images, (items) =>
      updateTodoList(items, changes, Date.now())
    )
  }
}
export interface TodoApi {
  onTodoPageHide?(flush: () => void): () => void
  listTodos(projectId: string): Promise<TodoItem[]>
  saveTodo(
    command: { projectId: string; images?: TodoImage[] } & (
      { draft: TodoDraft } | { drafts: TodoDraft[] }
    )
  ): Promise<void>
  readTodoImage(command: { projectId: string; id: string }): Promise<string>
}
