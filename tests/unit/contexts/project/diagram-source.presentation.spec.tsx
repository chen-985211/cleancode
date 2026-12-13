import { locateWorkspaceSource } from '../../../../src/contexts/project/presentation/components/workspace-files/workspaceSourceLocation'
import { createRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  WorkspaceFilesControl,
  type WorkspaceFilesTarget
} from '../../../../src/contexts/project/presentation/components/workspace-files/WorkspaceFilesControl'
import { createWorkbenchSnapshot } from '../../../fixtures/presentation/appShellFixtures'
import { I18nProvider } from '../../../../src/presentation/i18n/I18nProvider'
import type { WorkspaceFilesApi } from '../../../../src/contexts/project/application/dto/WorkspaceFiles'

it('matches complete identifiers, reports ambiguous occurrences and rejects obsolete references', () => {
  const path = 'main.ts',
    symbol = 'save'
  expect(locateWorkspaceSource('saveAs()', { path, symbol, line: 1 })).toBeNull()
  expect(locateWorkspaceSource('save()\nsave()', { path, symbol })).toBeNull()
  expect(locateWorkspaceSource('saveAs()\nfunction save() {}', { path, symbol })).toMatchObject({
    line: 2
  })
})
it('jumps to source with the real editor and reuses a local draft when revisiting a symbol', async () => {
  const target = createRef<WorkspaceFilesTarget>()
  const project = createWorkbenchSnapshot('/work/demo', 'demo').project
  const read = vi.fn<WorkspaceFilesApi['read']>(async () => ({
    kind: 'text',
    text: 'start\r\nfunction render() {\r\n}\r\n',
    revision: 'one'
  }))
  const api: WorkspaceFilesApi = {
    list: async () => [],
    search: vi.fn(),
    read,
    watch: async () => () => {},
    save: vi.fn()
  }
  render(
    <I18nProvider initialLocale="en">
      <div className="app-shell">
        <WorkspaceFilesControl
          ref={target}
          api={api}
          project={project}
          workspace={project.workspaces[0]!}
        />
      </div>
    </I18nProvider>
  )
  const path = 'lib/main.ts'
  expect(target.current).not.toBeNull()
  await act(async () => target.current!.open({ path, symbol: 'render', line: 2, endLine: 3 }))
  const editor = await screen.findByRole<HTMLTextAreaElement>('textbox', {
    name: 'Edit lib/main.ts'
  })
  const selection = () => editor.value.slice(editor.selectionStart, editor.selectionEnd)
  expect(selection()).toBe('function render() {\n}')
  const initialReads = read.mock.calls.length
  fireEvent.change(editor, { target: { value: 'draft\nfunction newer() {}' } })
  await act(async () => target.current!.open({ path, symbol: 'newer' }))
  expect(selection()).toBe('newer')
  expect(read).toHaveBeenCalledTimes(initialReads)
  await act(async () => target.current!.open({ path, line: 7 }))
  expect(screen.getByRole('alert')).toHaveTextContent(/location/i)
  expect(editor.value).toContain('draft')
})
