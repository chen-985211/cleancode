import { createRoot } from 'react-dom/client'
import '../../../src/platform/renderer-bootstrap/renderer.css'
import '../../../src/presentation/app-shell/shell/AppShell.css'
import type { TodoApi } from '../../../src/contexts/todo/application/ProjectTodos'
import {
  applyTodoGroupOrder,
  updateTodoList,
  type TodoDraft
} from '../../../src/contexts/todo/domain/ProjectTodoList'
import { ProjectTodoDrawer } from '../../../src/contexts/todo/presentation/ProjectTodoDrawer'
import { blankTodo } from '../../../src/contexts/todo/presentation/TodoSession'
import { useThemePreference } from '../../../src/presentation/app-shell/app-features/settings/useThemePreference'
import { I18nProvider } from '../../../src/presentation/i18n/I18nProvider'
import { TooltipProvider } from '../../../src/presentation/shared/components/Tooltip'

interface TodoFixtureInput {
  rows?: Pick<TodoDraft, 'text' | 'status'>[]
  locale?: 'zh-CN' | 'en'
}

// This entry mounts a fresh production drawer for each navigation.
// eslint-disable-next-line react-refresh/only-export-components
function ThemedDrawer({ api }: { api: TodoApi }) {
  useThemePreference()
  return (
    <div className="app-shell app-shell--sidebar-collapsed">
      <section className="app-shell__workspace">
        <ProjectTodoDrawer projectId="fixture" api={api} />
      </section>
    </div>
  )
}

function mountProjectTodos({ rows = [], locale = 'zh-CN' }: TodoFixtureInput) {
  const drafts = rows.map((row) => ({ ...blankTodo(), ...row }))
  let items = updateTodoList([], drafts, Date.now())
  const images = new Map<string, string>()
  const api: TodoApi = {
    listTodos: async () => items,
    saveTodo: async (command) => {
      items = (command.orders ?? []).reduce(
        applyTodoGroupOrder,
        updateTodoList(items, 'draft' in command ? command.draft : command.drafts, Date.now())
      )
      for (const image of command.images ?? []) images.set(image.id, image.data)
    },
    readTodoImage: async ({ id }) => {
      const image = images.get(id)
      if (!image) throw new Error('Unknown to-do image ' + id)
      return image
    }
  }
  createRoot(document.getElementById('root')!).render(
    <I18nProvider initialLocale={locale}>
      <TooltipProvider>
        <ThemedDrawer api={api} />
      </TooltipProvider>
    </I18nProvider>
  )
}

declare global {
  interface Window {
    mountProjectTodos: typeof mountProjectTodos
  }
}
window.mountProjectTodos = mountProjectTodos
