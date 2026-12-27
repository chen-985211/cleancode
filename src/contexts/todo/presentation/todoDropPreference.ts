import { saveLocalPreference } from '../../../presentation/shared/localPreferenceWrites'
export type TodoDropMode = 'fill' | 'send'

const key = 'cleancode.todo.agent-drop-mode'
let unsavedMode: TodoDropMode | undefined

export function readTodoDropMode(): TodoDropMode {
  if (unsavedMode) return unsavedMode
  try {
    return window.localStorage.getItem(key) === 'send' ? 'send' : 'fill'
  } catch {
    return 'fill'
  }
}

export function writeTodoDropMode(mode: TodoDropMode) {
  unsavedMode = mode
  saveLocalPreference('todo', () => {
    window.localStorage.setItem(key, mode)
    unsavedMode = undefined
  })
}
