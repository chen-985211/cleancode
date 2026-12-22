import { findTerminalFileLinkCandidates } from '../../../../src/contexts/run/presentation/terminal-surface/terminalFileLinks'
import { localImageTarget } from '../../../../src/contexts/run/presentation/terminal-surface/terminalImageLinks'

describe('OSC 8 image destinations', () => {
  it.each([
    ['file:///work/test%20results/%E5%9B%BE.png#part', '/work/test results/图.png'],
    ['file:///C:/My%20Project/home.png', 'C:/My Project/home.png'],
    ['file://localhost/work/file.jpg', '/work/file.jpg'],
    ['test-results/图.png', 'test-results/图.png'],
    [String.raw`C:\work\home.jpeg`, String.raw`C:\work\home.jpeg`],
    ['https://site/test.png', null],
    ['file://network/share/test.png', null],
    ['file:////share/test.png', null],
    ['file:///x%2fy.png', null],
    ['file:///bad%00.png', null],
    ['file:///bad%XX.png', null],
    ['file:///etc/file.ts', null],
    ['ssh:folder/a.png', null]
  ])('resolves only local image references in %s', (input, expected) => {
    expect(localImageTarget(input)).toBe(expected)
  })
})

describe('terminal file link recognition', () => {
  it('recognizes workspace-style paths with optional line and column suffixes', () => {
    expect(findTerminalFileLinkCandidates('at src/example.ts:12:4 and ./README.md:9')).toEqual([
      { startIndex: 3, text: 'src/example.ts:12:4' },
      { startIndex: 27, text: './README.md:9' }
    ])
  })

  it('does not turn URLs, flags, or plain words into local path candidates', () => {
    expect(
      findTerminalFileLinkCandidates('https://example.com/a.ts --config option package.json')
    ).toEqual([])
  })

  it.each([
    ['src/app.ts:17:3: error TS1001', 'src/app.ts:17:3'],
    ['src/app.ts:17:const x', 'src/app.ts:17'],
    ['src/app.ts:17:3:const x', 'src/app.ts:17:3'],
    ['main.ts:17: error', 'main.ts:17'],
    ['at C:\\work\\app.ts:17:3: error', 'C:\\work\\app.ts:17:3'],
    ['"src/app.ts:17:literal"', 'src/app.ts:17:literal'],
    ['![result](./shots/页面.png)', './shots/页面.png'],
    ['shot.png', 'shot.png'],
    ['Saved "my screen.v2.png"', 'my screen.v2.png'],
    ['see `package.json`', 'package.json'],
    ['![result](./out/shot (1).png)', './out/shot (1).png'],
    ['修复了 `src/view.tsx:23:5`。', 'src/view.tsx:23:5'],
    ['"src/my view.ts:3"', 'src/my view.ts:3'],
    ['![shot](./my shots/home page.png)', './my shots/home page.png'],
    [String.raw`C:\repo\shot.png`, String.raw`C:\repo\shot.png`],
    ['main.ts:34', 'main.ts:34'],
    ['截图：./test.png。', './test.png']
  ])('recognizes path in %s', (line, text) => {
    expect(findTerminalFileLinkCandidates(line)).toEqual([{ startIndex: line.indexOf(text), text }])
  })
  it('does not reinterpret remote images as local files', () => {
    expect(
      findTerminalFileLinkCandidates('![screen](https://host/a.png) file:///home/b.jpg')
    ).toEqual([])
  })
})
