import {
  AppError,
  type AppErrorDetails
} from '../../../../shared-kernel/application/errors/AppError'

export const todoErrorCodes = ['TODO_CHANGED', 'TODO_INVALID_EDIT', 'TODO_NOT_FOUND'] as const
type TodoErrorCode = (typeof todoErrorCodes)[number]
export class TodoError extends AppError<TodoErrorCode> {
  readonly context = 'todo'
  constructor(code: TodoErrorCode, message: string, details?: AppErrorDetails) {
    super({ code, message, details, isExpected: true })
  }
}
