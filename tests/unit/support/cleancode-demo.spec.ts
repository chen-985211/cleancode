import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const builder = fileURLToPath(
  new URL('../../../.agents/skills/cleancode-demo/scripts/build.mjs', import.meta.url)
)
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (
    html: string,
    options: {
      url: string
      runScripts: 'dangerously'
      beforeParse: (window: Window & typeof globalThis) => void
    }
  ) => { window: Window }
}
const built = new Map<string, string>()
let active: Window | undefined

afterEach(() => {
  active?.close()
  active = undefined
})

function render(source: 'settings' | 'starter', previous?: string) {
  const html =
    built.get(source) ?? execFileSync(process.execPath, [builder, source], { encoding: 'utf8' })
  built.set(source, html)
  // Only the two checked-in skill fixtures execute. No external resources are loaded.
  const { window } = new JSDOM(html, {
    url: 'https://demo.invalid/',
    runScripts: 'dangerously',
    beforeParse(w) {
      w.HTMLElement.prototype.scrollIntoView = vi.fn()
      w.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn() })
      if (previous) w.localStorage.setItem('cleancode.preferences.review.1', previous)
    }
  })
  active?.close()
  active = window
  const find = (selector: string) => window.document.querySelector<HTMLElement>(selector)
  function click(selector: string) {
    const el = find(selector)
    if (!el) throw new Error('Missing control ' + selector)
    el.click()
  }
  const pick = (id: string, vote: 'yes' | 'no') =>
    click('[data-id="' + id + '"][data-vote="' + vote + '"]')
  const mode = (name: 'pick' | 'preview') => click('[data-mode="' + name + '"]')
  const page = (id: string) => click('[data-page="' + id + '"]')
  return { click, find, pick, mode, page, window }
}

describe('cleancode demo skill', () => {
  it('shows the launch command for a supported Agent selected in settings', () => {
    const d = render('settings', JSON.stringify({ values: { defaultAgent: 'OpenCode' } }))
    d.page('agents')
    const select = d.find('#r-defaultAgent select') as HTMLSelectElement
    expect(Array.from(select.options, ({ value }) => value)).toEqual([
      'Codex',
      'Claude Code',
      'OpenCode'
    ])
    const dialog = d.find('#dialog') as HTMLDialogElement
    dialog.showModal = vi.fn()
    d.click('[data-id="cmd"][data-action="example"]')
    expect(dialog.querySelector('pre')?.textContent).toContain('OpenCode\n命令      opencode')
  })

  it('keeps existing, accepted and undecided options while excluding rejected ones across reload and search', () => {
    const d = render('settings')
    d.page('general')
    d.pick('start', 'no')
    d.pick('login', 'no')
    d.pick('tray', 'yes')
    d.mode('preview')
    expect(d.find('#r-start')).toBeNull()
    expect(d.find('#r-login')).toBeNull()
    expect(d.find('#r-tray')).not.toBeNull()
    expect(d.find('#r-awake')).not.toBeNull()
    const input = d.find('#search') as HTMLInputElement
    input.value = '开机自启动'
    input.dispatchEvent(new input.ownerDocument.defaultView!.Event('input'))
    expect(d.find('#hits [data-jump="login"]')).toBeNull()
    const restored = render(
      'settings',
      d.window.localStorage.getItem('cleancode.preferences.review.1')!
    )
    expect(restored.find('#r-login')).toBeNull()
    expect(restored.find('#r-tray')).not.toBeNull()
    restored.click('#list')
    restored.click('[data-filter="no"]')
    restored.click('[data-jump="login"]')
    expect(restored.find('[data-id="login"][data-vote="no"]')?.getAttribute('aria-pressed')).toBe(
      'true'
    )
    restored.pick('login', 'no')
    restored.mode('preview')
    expect(restored.find('#r-login')).not.toBeNull()
  })
  it('filters linked rows, effects and sections, while keeping the strict list preview distinct', () => {
    const d = render('settings')
    d.pick('scheme', 'no')
    d.pick('liveTerm', 'no')
    d.pick('size', 'yes')
    d.mode('preview')
    expect(d.find('#sample')).toBeNull()
    expect(d.find('#r-history')).not.toBeNull()
    expect(d.find('#r-height')).not.toBeNull()
    d.page('look')
    expect(d.find('#r-goColor')).toBeNull()
    d.click('#list')
    d.click('[data-action="curate"]')
    expect(d.find('#r-size')).not.toBeNull()
    expect(d.find('#r-history')).not.toBeNull()
    expect(d.find('#r-height')).toBeNull()
    d.mode('preview')
    expect(d.find('#r-height')).not.toBeNull()
    expect(d.find('#r-scheme')).toBeNull()
  })
  it('keeps both boards solid by default and after rejecting a previously tried background', () => {
    const d = render('settings')
    d.page('canvas')
    expect(d.find('.board')).not.toBeNull()
    expect(d.find('.board.dots, .board.grid')).toBeNull()
    d.click('[data-id="canvasStyle"][data-index="1"]')
    expect(d.find('.board.grid')).not.toBeNull()
    d.pick('canvasStyle', 'no')
    d.mode('preview')
    expect(d.find('#r-canvasStyle')).toBeNull()
    expect(d.find('.board.grid, .board.dots')).toBeNull()
    expect(d.find('#r-contrast')).not.toBeNull()
    d.page('workspace')
    expect(d.find('.board')).not.toBeNull()
    expect(d.find('.board.dots, .board.grid')).toBeNull()
    d.page('look')
    expect(d.find('#r-goCanvas')).toBeNull()
    d.mode('pick')
    d.page('canvas')
    expect(d.find('.board.grid')).not.toBeNull()
  })

  it('ignores legacy dots on reload without losing the contrast value or votes', () => {
    const d = render(
      'settings',
      JSON.stringify({
        current: 'canvas',
        review: false,
        values: { canvasStyle: '点阵', contrast: 75 },
        decisions: { canvasStyle: 'no', contrast: 'yes' }
      })
    )
    expect(d.find('#r-canvasStyle')).toBeNull()
    expect(d.find('.board')?.classList.contains('dots')).toBe(false)
    expect((d.find('#r-contrast input') as HTMLInputElement).value).toBe('75')
    d.click('#list')
    d.click('[data-action="curate"]')
    expect(d.find('#r-contrast')).not.toBeNull()
    expect(d.find('.board')?.classList.contains('dots')).toBe(false)
  })

  it('reuses the same interaction for a different design, pruning empty pages in both layouts', () => {
    const d = render('starter')
    d.pick('showActivity', 'no')
    d.page('find')
    d.pick('showProject', 'no')
    d.mode('preview')
    expect(d.find('[data-page="find"]')).toBeNull()
    expect(d.find('#compact option[value="find"]')).toBeNull()
    expect(d.find('#r-branchName')).not.toBeNull()
    expect(d.find('#preview')?.textContent).not.toContain('等待输入')
    d.mode('pick')
    expect(d.find('#preview')?.textContent).toContain('等待输入')
    d.page('find')
    expect(d.find('#r-showProject')).not.toBeNull()
  })
})
