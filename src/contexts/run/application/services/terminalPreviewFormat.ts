const languages = new Map<string, string>()
for (const [language, extensions] of Object.entries({
  typescript: 'ts tsx mts cts',
  javascript: 'js jsx cjs mjs',
  python: 'py pyw',
  xml: 'xml html htm vue svelte',
  java: 'java',
  kotlin: 'kt kts',
  swift: 'swift',
  go: 'go',
  ruby: 'rb',
  rust: 'rs',
  sql: 'sql',
  c: 'c h',
  cpp: 'cpp cxx cc hh hpp',
  csharp: 'cs',
  php: 'php',
  css: 'css',
  scss: 'scss',
  less: 'less',
  bash: 'sh bash zsh',
  json: 'json jsonc',
  markdown: 'md mdx',
  yaml: 'yaml yml',
  ini: 'toml ini',
  lua: 'lua',
  diff: 'patch diff',
  plaintext: 'txt dart r zig scala ex exs'
})) {
  for (const extension of extensions.split(' ')) languages.set(extension, language)
}

export function terminalPreviewFormat(path: string) {
  const extension = /\.([a-z0-9]+)(?::\d+){0,2}$/iu.exec(path)?.[1]?.toLowerCase()
  if (!extension) return null
  if (/^(png|jpg|jpeg|gif|webp)$/u.test(extension)) {
    return { kind: 'image' as const, mime: 'image/' + (extension === 'jpg' ? 'jpeg' : extension) }
  }
  const language = languages.get(extension)
  return language ? { kind: 'code' as const, language } : null
}
