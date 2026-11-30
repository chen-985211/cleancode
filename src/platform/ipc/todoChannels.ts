export const todoChannels = {
  changed: 'cleancode:todos-changed',
  list: 'cleancode:list-todos',
  save: 'cleancode:save-todo',
  drain: 'cleancode:drain-todo-writes',
  image: 'cleancode:read-todo-image',
  prepareForAgent: 'cleancode:prepare-todo-for-agent'
} as const
