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
  projectId: string
  id: string
  selection?: TodoAttachmentSelection
}
export interface TodoRepository {
  list(projectId: string): Promise<TodoItem[]>
  prepareForAgent(
    projectId: string,
    id: string,
    pngImages?: readonly TodoImage[],
    selection?: TodoAttachmentSelection
  ): Promise<TodoAgentPreparation>
  image(projectId: string, id: string): Promise<string>
  change(
    projectId: string,
    images: TodoImage[],
    apply: (items: TodoItem[], initialRevision: number) => TodoItem[]
  ): Promise<void>
}
export class ProjectTodos {
  constructor(private readonly repository: TodoRepository) {}
  list(projectId: string) {
    return this.repository.list(projectId)
  }
  prepareForAgent(
    projectId: string,
    id: string,
    pngImages?: readonly TodoImage[],
    selection?: TodoAttachmentSelection
  ) {
    return this.repository.prepareForAgent(projectId, id, pngImages, selection)
  }
  image(projectId: string, id: string) {
    return this.repository.image(projectId, id)
  }
  save(
    projectId: string,
    changes: TodoDraft | TodoDraft[],
    images: TodoImage[] = [],
    orders: TodoGroupOrder[] = [],
    bases?: TodoDraft[],
    preceding?: TodoDraft[]
  ) {
    return this.repository.change(projectId, images, (items, initialRevision) => {
      const drafts = Array.isArray(changes) ? changes : [changes]
      return orders.reduce(
        applyTodoGroupOrder,
        applyDesktopTodoDrafts(items, drafts, bases ?? [], Date.now(), initialRevision, preceding)
      )
    })
  }
}
export interface TodoApi {
  onTodosChanged?(listener: (projectId: string) => void): () => void
  onTodoPageHide?(flush: () => void): () => void
  listTodos(projectId: string): Promise<TodoItem[]>
  saveTodo(
    command: {
      projectId: string
      bases?: TodoDraft[]
      preceding?: TodoDraft[]
      images?: TodoImage[]
      orders?: TodoGroupOrder[]
    } & ({ draft: TodoDraft } | { drafts: TodoDraft[] })
  ): Promise<void>
  readTodoImage(command: { projectId: string; id: string }): Promise<string>
}
