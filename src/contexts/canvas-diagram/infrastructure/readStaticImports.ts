// Parse syntax only. Importing the parser lazily keeps it off the startup path.
export async function readStaticImports(path: string, source: string) {
  const { parse } = await import('@babel/parser')
  const program = parse(source, {
    sourceType: 'unambiguous',
    plugins: [
      ...(/\.[cm]?tsx?$/i.test(path) ? ['typescript' as const] : []),
      ...(/\.(?:jsx?|tsx)$/i.test(path) ? ['jsx' as const] : []),
      'decorators-legacy'
    ]
  }).program
  return program.body.flatMap((node) => {
    if (
      node.type === 'ImportDeclaration' ||
      node.type === 'ExportAllDeclaration' ||
      node.type === 'ExportNamedDeclaration'
    )
      return node.source ? [node.source.value] : []
    return []
  })
}
