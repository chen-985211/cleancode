const extensions: Record<string, string> = {
  mjs: 'js',
  cjs: 'js',
  jsx: 'js',
  mts: 'ts',
  cts: 'ts',
  tsx: 'ts',
  zsh: 'bash',
  svg: 'xml',
  md: 'markdown',
  mkd: 'markdown',
  mkdown: 'markdown',
  mdown: 'markdown',
  yml: 'yaml',
  txt: 'plaintext',
  text: 'plaintext',
  editorconfig: 'ini',
  gitconfig: 'ini',
  npmrc: 'ini'
}

export function workspaceFileLanguage(path: string) {
  const name = path.split('/').at(-1)!.toLowerCase()
  if (name === '.env' || name.startsWith('.env.')) return 'ini'
  const extension = name.split('.').at(-1)!
  return Object.hasOwn(extensions, extension) ? extensions[extension] : extension
}
