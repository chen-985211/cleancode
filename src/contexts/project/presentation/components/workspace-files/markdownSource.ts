import type { createLowlight } from 'lowlight'
import { parse, postprocess, preprocess } from 'micromark'

type Highlighter = ReturnType<typeof createLowlight>
type SourceNodes = ReturnType<Highlighter['highlight']>['children']

const roles: Partial<Record<string, string>> = {
  atxHeading: 'hljs-section',
  strong: 'hljs-strong',
  emphasis: 'hljs-emphasis',
  blockQuotePrefix: 'hljs-punctuation',
  listItemPrefix: 'hljs-bullet',
  codeFencedFence: 'hljs-punctuation',
  labelImageMarker: 'hljs-punctuation',
  labelMarker: 'hljs-punctuation',
  resourceMarker: 'hljs-punctuation',
  resourceDestination: 'hljs-link',
  resourceTitle: 'hljs-link',
  definitionDestination: 'hljs-link',
  autolinkProtocol: 'hljs-link'
}

// Use the same CommonMark tokenizer as the reading view. Source offsets preserve every literal,
// including the separators that have no special meaning in ordinary prose.
export function markdownSource(text: string, highlighter: Highlighter): SourceNodes {
  const events = postprocess(
    parse()
      .document()
      .write(preprocess()(text, undefined, true))
  )
  const nodes: SourceNodes = []
  let position = 0
  let fenceLanguage = ''
  function append(value: string, role = 'workspace-file-prose') {
    if (value)
      nodes.push({
        type: 'element',
        tagName: 'span',
        properties: { className: [role] },
        children: [{ type: 'text', value }]
      })
  }
  for (const [event, token] of events) {
    if (event !== 'enter') {
      if (token.type === 'codeFenced') fenceLanguage = ''
      continue
    }
    const { type, start, end } = token
    if (type === 'codeFenced') fenceLanguage = ''
    if (type === 'codeFencedFenceInfo')
      fenceLanguage = text.slice(start.offset, end.offset).toLowerCase()
    if (start.offset < position) continue
    const role = roles[type]
    const code = type === 'codeFlowValue' && fenceLanguage && highlighter.registered(fenceLanguage)
    if (!role && !code) continue
    append(text.slice(position, start.offset))
    const value = text.slice(start.offset, end.offset)
    if (code) nodes.push(...highlighter.highlight(fenceLanguage, value).children)
    else append(value, role)
    position = end.offset
  }
  append(text.slice(position))
  return nodes
}
