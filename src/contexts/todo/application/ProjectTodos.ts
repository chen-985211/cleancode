import { applyDesktopTodoDrafts } from '../domain/rebaseTodoDraft'
import {
  applyTodoGroupOrder,
  type TodoDraft,
  type TodoGroupOrder,
  type TodoItem
} from '../domain/ProjectTodoList'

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
export type TodoAttachmentSelection = { kind: 'link'; url: string } | { kind: 'image'; id: string }
export interface TodoAgentSource {
  projectId?: string
  id: string
  selection?: TodoAttachmentSelection
}
export interface TodoRepository {
  list(): Promise<TodoItem[]>
  prepareForAgent(
    id: string,
    pngImages?: readonly TodoImage[],
    selection?: TodoAttachmentSelection
  ): Promise<TodoAgentPreparation>
  image(id: string): Promise<string>
  change(images: TodoImage[], apply: (items: TodoItem[]) => TodoItem[]): Promise<void>
}
export class ProjectTodos {
  constructor(private readonly repository: TodoRepository) {}
  list() {
    return this.repository.list()
  }
  prepareForAgent(
    id: string,
    pngImages?: readonly TodoImage[],
    selection?: TodoAttachmentSelection
  ) {
    return this.repository.prepareForAgent(id, pngImages, selection)
  }
  image(id: string) {
    return this.repository.image(id)
  }
  save(
    changes: TodoDraft | TodoDraft[],
    images: TodoImage[] = [],
    orders: TodoGroupOrder[] = [],
    bases?: TodoDraft[]
  ) {
    return this.repository.change(images, (items) => {
      const drafts = Array.isArray(changes) ? changes : [changes]
      return orders.reduce(
        applyTodoGroupOrder,
        applyDesktopTodoDrafts(items, drafts, bases ?? [], Date.now())
      )
    })
  }
}
export interface TodoApi {
  onTodosChanged?(refresh: () => void): () => void
  onTodoPageHide?(flush: () => void): () => void
  listTodos(projectId?: string): Promise<TodoItem[]>
  saveTodo(
    command: {
      projectId?: string
      bases?: TodoDraft[]
      images?: TodoImage[]
      orders?: TodoGroupOrder[]
    } & ({ draft: TodoDraft } | { drafts: TodoDraft[] })
  ): Promise<void>
  readTodoImage(command: { projectId?: string; id: string }): Promise<string>
}
