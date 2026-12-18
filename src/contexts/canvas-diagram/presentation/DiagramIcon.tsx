import { memo } from 'react'
import type { DiagramNode } from '../application/CanvasDiagrams'
import { DiagramGlyph } from './DiagramGlyph'
import type { DiagramGlyphName as SymbolName } from './diagramGlyphs'
import brands from './diagramBrands.json'

type Shape = Exclude<DiagramNode['shape'], 'text' | 'note' | undefined>
const shapeIcons = {
  client: 'laptop',
  service: 'cloud',
  database: 'database',
  queue: 'queue',
  document: 'document',
  process: 'settings',
  decision: 'decision',
  start: 'flag',
  end: 'flag'
} satisfies Record<Shape, SymbolName>

// Match names in mixed Chinese/English labels without matching parts of identifiers.
// Only catalog entries can become asset paths. Labels never supply a URL.
function brandLookup(catalog: Record<string, string[]>) {
  const names = new Map<string, string>()
  for (const [asset, aliases] of Object.entries(catalog)) {
    for (const alias of aliases) names.set(alias.toLowerCase(), asset)
  }
  const alternatives = [...names.keys()]
    // Short words such as "Go" need an exact match or a qualified alias.
    .filter((name) => !/^[a-z]{1,2}$/.test(name))
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  // Permit version suffixes such as Vue3.
  const pattern = new RegExp('(?<![a-z0-9])(?:' + alternatives.join('|') + ')(?![a-z])')
  return (label: string) => {
    const match = names.has(label) ? label : pattern.exec(label)?.[0]
    return match && names.get(match)
  }
}

const aiBrand = brandLookup(brands.lobe)
const techBrand = brandLookup(brands.svgl)
const darkVariants = new Map(Object.entries(brands.dark))
const concepts: [RegExp, SymbolName][] = [
  [/鉴权|认证|授权|权限|\b(?:auth|authentication|authorization|oauth2?)\b/, 'auth'],
  [/审批|审核|\b(?:review|approval)\b/, 'review'],
  [/清单|待办|\b(?:tasks?|todo)\b/, 'tasks'],
  [/协作|团队|\b(?:collaboration|team)\b/, 'team'],
  [/智能体|大模型|\b(?:agents?|ai|llm|chatbot)\b/, 'agent'],
  [/画布|图解|工作台|\b(?:canvas|diagram|workbench)\b/, 'board'],
  [/调度器|\bscheduler\b/, 'settings'],
  [/工具桥|网关|\b(?:rpc|bridge|gateway)\b/, 'link'],
  [/终端|命令行|\b(?:cli|terminal|shell)\b/, 'terminal'],
  [/工具执行|执行与审计|\b(?:tool execution|execution & audit)\b/, 'toolbox'],
  [/数据库|\b(?:database|db)\b/, 'database'],
  [/消息队列|\bqueue\b/, 'queue'],
  [/用户|\busers?\b/, 'person'],
  [/剪贴板|\bclipboard\b/, 'clipboard'],
  [/浏览器|\bbrowser\b/, 'globe']
]

function illustration(label: string, shape: Shape) {
  const name = label.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
  const ai = aiBrand(name)
  if (ai) return { set: 'lobe' as const, glyph: ai, monochrome: !ai.endsWith('-color') }
  const tech = techBrand(name)
  if (tech) return { set: 'svgl' as const, glyph: tech, dark: darkVariants.get(tech) }
  const concept = shape !== 'decision' && concepts.find(([pattern]) => pattern.test(name))
  const glyph = concept ? concept[1] : shapeIcons[shape]
  return { set: 'generic' as const, glyph }
}

const base = import.meta.env.BASE_URL + 'diagram-icons/'

export const DiagramIcon = memo(function DiagramIcon({
  label,
  shape
}: {
  label: string
  shape: Shape
}) {
  const icon = illustration(label, shape)
  if (icon.set === 'generic') {
    return (
      <span className="diagram-icon" aria-hidden="true" data-icon-glyph={icon.glyph}>
        <DiagramGlyph name={icon.glyph} />
      </span>
    )
  }
  const { set, glyph, dark, monochrome } = icon
  const path = base + set + '/'
  return (
    <span
      className="diagram-icon"
      aria-hidden="true"
      data-icon-set={set}
      data-monochrome={monochrome}
    >
      <img src={path + glyph + '.svg'} alt="" draggable={false} data-variant={dark && 'light'} />
      {dark && <img src={path + dark + '.svg'} alt="" draggable={false} data-variant="dark" />}
    </span>
  )
})
