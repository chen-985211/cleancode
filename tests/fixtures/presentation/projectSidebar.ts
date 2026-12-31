export function startWithProjectTree() {
  const key = 'cleancode.project-sidebar'
  const previous = window.localStorage.getItem(key)
  window.localStorage.setItem(key, JSON.stringify({ version: 1, style: 'tree' }))
  return () => {
    if (previous === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, previous)
  }
}
