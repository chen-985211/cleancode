import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const read = (path) => readFileSync(path, 'utf8')
const assets = fileURLToPath(new URL('../assets/', import.meta.url))
const asset = (file) => read(join(assets, file))
const require = createRequire(import.meta.url)
const [source, target, flag] = process.argv.slice(2)
if (!source || (flag && flag !== '--replace')) {
  throw Error('Usage: node build.mjs <settings|starter|catalog.html> [output.html] [--replace]')
}

const catalog =
  source === 'settings' || source === 'starter' ? join(assets, source + '.html') : resolve(source)
const content = [
  asset('registry.html'),
  read(catalog).replace('<!-- settings-preview -->', () => asset('settings-preview.html')),
  asset('state.html'),
  asset('pages.html'),
  asset('interactions.html')
].join('\n')
const css = ['layout', 'controls', 'samples', 'review', 'responsive']
  .map((name) => asset(name + '.css'))
  .join('\n')

const icons = [
  'Check',
  'X',
  'Eye',
  'CheckSquare',
  'ClipboardText',
  'Moon',
  'Sun',
  'MagnifyingGlass',
  'ArrowLeft',
  'ArrowRight',
  'CheckCircle',
  'ArrowCounterClockwise',
  'CaretDown',
  'CaretRight',
  'FunnelSimple',
  'Minus',
  'Plus',
  'DownloadSimple',
  'Copy',
  'GearSix',
  'Keyboard',
  'Bell',
  'SquaresFour',
  'GitBranch',
  'TerminalWindow',
  'ListChecks',
  'Robot',
  'PlugsConnected',
  'HardDrives',
  'Bug',
  'Info',
  'SlidersHorizontal',
  'CircleHalf',
  'FolderOpen',
  'Code',
  'Stack',
  'FileText',
  'Play',
  'Palette'
]
const symbols = await Promise.all(
  icons.map(async (name) => {
    const module = await import('@phosphor-icons/react/dist/ssr/' + name)
    const svg = renderToStaticMarkup(createElement(module[name]))
    const paths = svg.slice(svg.indexOf('>') + 1, -6)
    return '<symbol id="i' + name + '" viewBox="0 0 256 256">' + paths + '</symbol>'
  })
)
const license = read(
  join(dirname(require.resolve('@phosphor-icons/react/package.json')), 'LICENSE')
)
const logo = readFileSync(new URL('../../../../public/app-icon.svg', import.meta.url)).toString(
  'base64'
)
const html = asset('shell.html')
  .replaceAll('__LOGO__', 'data:image/svg+xml;base64,' + logo)
  .replace('<!-- __LICENSE__ -->', () => '<!-- ' + license + ' -->')
  .replace('<!-- symbols -->', () => symbols.join('\n'))
  .replace('<!-- styles -->', () => '<style>\n' + css + '</style>')
  .replace('<!-- demo -->', () => content)

if (!target) process.stdout.write(html)
else {
  const output = resolve(target)
  if (!output.endsWith('.html') || output === catalog || dirname(output) === assets)
    throw Error('请选择独立的 .html 输出文件')
  mkdirSync(dirname(output), { recursive: true })
  writeFileSync(output, html, { flag: flag === '--replace' ? 'w' : 'wx' })
  process.stdout.write(output + '\n')
}
