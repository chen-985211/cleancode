// Project the displayed viewport-independent scene into portable SVG primitives.
// Only visible content inside the stage is exported, never the inspector, links to
// source files, author IDs, offscreen DOM or arbitrary HTML.
const ns = 'http://www.w3.org/2000/svg'
function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, number | string>
) {
  const node = document.createElementNS(ns, tag)
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value))
  return node
}
function inlineIcon(img: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 80
  const ctx = canvas.getContext('2d')!
  ctx.filter = getComputedStyle(img.parentElement!).filter
  ctx.drawImage(img, 0, 0, 80, 80)
  return canvas.toDataURL()
}
function portableSvg(root: HTMLElement, title: string) {
  const stage = root.querySelector<HTMLElement>('.diagram-stage')!
  const origin = stage.getBoundingClientRect()
  const width = stage.offsetWidth,
    height = stage.offsetHeight
  if (!width || !origin.width) throw new Error('Diagram is not visible')
  const factor = width / origin.width
  const heading = 38
  function place(rect: DOMRect) {
    return {
      x: (rect.x - origin.x) * factor,
      y: (rect.y - origin.y) * factor + heading,
      width: rect.width * factor,
      height: rect.height * factor
    }
  }
  const svg = svgElement('svg', {
    width,
    height: height + heading,
    viewBox: [0, 0, width, height + heading].join(' '),
    'font-family': 'system-ui, sans-serif'
  })
  const bg = root.dataset.preset === 'paper' ? 'var(--cc-diagram-paper)' : 'var(--cc-canvas)'
  // Resolve custom properties such as light-dark() against the active document.
  const probe = document.createElement('div')
  probe.style.cssText = 'position:absolute;visibility:hidden'
  stage.append(probe)
  function resolveColor(value: string) {
    probe.style.color = value
    return getComputedStyle(probe).color
  }
  const transparent = resolveColor('transparent')
  const canvasColor = resolveColor(bg)
  const gridColor = resolveColor('var(--cc-grid-line)')
  probe.remove()
  svg.append(svgElement('rect', { width, height: height + heading, fill: canvasColor }))
  if (root.dataset.preset === 'blueprint') {
    const defs = svgElement('defs', {})
    const grid = svgElement('pattern', {
      id: 'grid',
      width: 20,
      height: 20,
      patternUnits: 'userSpaceOnUse'
    })
    grid.append(svgElement('path', { d: 'M20 0H0V20', stroke: gridColor, fill: 'none' }))
    defs.append(grid)
    svg.append(defs, svgElement('rect', { width, height, y: heading, fill: 'url(#grid)' }))
  }
  const headingText = svgElement('text', {
    x: 20,
    y: 29,
    'font-weight': 600,
    fill: getComputedStyle(root).color,
    'font-size': 16
  })
  headingText.textContent = title
  svg.append(headingText)
  if (title.length * 16 > width - 36) {
    const t = svgElement('title', {})
    t.textContent = title
    svg.append(t)
    headingText.textContent = title.slice(0, Math.max(1, Math.floor((width - 44) / 16))) + '…'
  }
  function paint(el: Element) {
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const style = getComputedStyle(el)
    if (style.visibility === 'hidden') return
    const pos = place(rect)
    if (el instanceof HTMLImageElement) {
      if (el.naturalWidth) svg.append(svgElement('image', { ...pos, href: inlineIcon(el) }))
      return
    }
    if (el instanceof SVGSVGElement) {
      const copy = el.cloneNode(true) as SVGSVGElement
      for (const [k, v] of Object.entries(pos)) copy.setAttribute(k, String(v))
      copy.setAttribute('color', style.color)
      // DiagramGlyph animates only presentation properties. Its path geometry
      // always describes the full resting icon, including mid-stroke exports.
      if (el.hasAttribute('data-diagram-glyph')) {
        copy.replaceChildren(
          ...Array.from(el.querySelectorAll('path'), (path) =>
            svgElement('path', { d: path.getAttribute('d')! })
          )
        )
        svg.append(copy)
        return
      }
      const parts = copy.querySelectorAll('path,line,circle,rect')
      el.querySelectorAll('path,line,circle,rect').forEach((piece, i) => {
        if (piece.closest('defs')) {
          if (piece.getAttribute('fill') === 'var(--cc-canvas)')
            parts[i]!.setAttribute('fill', canvasColor)
          return
        }
        const computed = getComputedStyle(piece)
        for (const prop of [
          'fill',
          'stroke',
          'stroke-width',
          'stroke-dasharray',
          'stroke-linecap',
          'stroke-linejoin',
          'opacity'
        ]) {
          parts[i]!.setAttribute(prop, computed.getPropertyValue(prop))
        }
      })
      svg.append(copy)
      return
    }
    // Final states use an inset shadow on the canvas. SVG needs an explicit
    // ring, otherwise the initial and final symbols are indistinguishable.
    const terminal =
      stage.dataset.kind === 'state' &&
      el instanceof HTMLButtonElement &&
      (el.dataset.shape === 'start' || el.dataset.shape === 'end')
    if (terminal && el.dataset.status !== 'proposed') {
      const center = { cx: pos.x + pos.width / 2, cy: pos.y + pos.height / 2 }
      const r = Math.min(pos.width, pos.height) / 2
      svg.append(svgElement('circle', { ...center, r, fill: style.backgroundColor }))
      if (el.dataset.shape === 'end') {
        svg.append(
          svgElement('circle', { ...center, r: r - 2, fill: canvasColor }),
          svgElement('circle', { ...center, r: r - 6, fill: style.backgroundColor })
        )
      }
      return
    }
    const outlined = style.outlineStyle === 'dashed'
    const top = parseFloat(style.borderTopWidth)
    const stroke = outlined ? parseFloat(style.outlineWidth) : top
    if (stroke || style.backgroundColor !== transparent) {
      const radius = style.borderRadius.includes('%')
        ? pos.height / 2
        : parseFloat(style.borderRadius) || 0
      svg.append(
        svgElement('rect', {
          ...pos,
          rx: Math.min(radius, pos.height / 2),
          fill: style.backgroundColor,
          stroke: stroke ? (outlined ? style.outlineColor : style.borderTopColor) : 'none',
          'stroke-width': stroke,
          'stroke-dasharray': outlined || style.borderTopStyle === 'dashed' ? '5 4' : 'none'
        })
      )
    }
    // A mind-map leaf continues its incoming branch with a bottom border only.
    const bottom = parseFloat(style.borderBottomWidth)
    if (!top && bottom) {
      const y = pos.y + pos.height - bottom / 2
      svg.append(
        svgElement('line', {
          x1: pos.x,
          x2: pos.x + pos.width,
          y1: y,
          y2: y,
          stroke: style.borderBottomColor,
          'stroke-width': bottom,
          'stroke-dasharray': style.borderBottomStyle === 'dashed' ? '5 4' : 'none'
        })
      )
    }
    if (terminal) {
      const badge = getComputedStyle(el, '::before')
      const label = el.querySelector('.diagram-name')!
      const r = parseFloat(badge.width) / 2 + parseFloat(badge.borderLeftWidth)
      const center = {
        cx: place(label.getBoundingClientRect()).x - parseFloat(style.columnGap) - r,
        cy: pos.y + pos.height / 2
      }
      svg.append(svgElement('circle', { ...center, r, fill: badge.backgroundColor }))
      if (el.dataset.shape === 'end') {
        svg.append(
          svgElement('circle', { ...center, r: r - 2, fill: style.backgroundColor }),
          svgElement('circle', { ...center, r: r - 5, fill: badge.backgroundColor })
        )
      }
    }
    if (el instanceof HTMLElement && el.dataset.step) {
      const badge = getComputedStyle(el, '::before')
      const x = pos.x + 14,
        y = pos.y + pos.height / 2
      const text = svgElement('text', {
        x,
        y: y + 4,
        'text-anchor': 'middle',
        'font-size': 11,
        fill: badge.color
      })
      text.textContent = el.dataset.step
      svg.append(svgElement('circle', { cx: x, cy: y, r: 10, fill: badge.backgroundColor }), text)
    }
    for (const child of el.childNodes) {
      if (child instanceof Element) {
        paint(child)
        continue
      }
      if (!(child instanceof Text) || !child.data.trim() || pos.height < 3) continue
      const range = document.createRange()
      range.selectNodeContents(child)
      const label = place(range.getBoundingClientRect())
      const text = svgElement('text', {
        x: Math.max(pos.x, label.x),
        y: label.y + label.height * 0.5 + parseFloat(style.fontSize) * 0.35,
        fill: style.color,
        'font-size': parseFloat(style.fontSize),
        'font-weight': style.fontWeight
      })
      const available = Math.max(1, Math.min(pos.width, label.width))
      if (range.getClientRects().length > 1 || label.width > pos.width) {
        text.setAttribute('textLength', String(available))
        text.setAttribute('lengthAdjust', 'spacingAndGlyphs')
      }
      text.textContent = child.data
      svg.append(text)
    }
  }
  for (const child of stage.children) paint(child)
  return new XMLSerializer().serializeToString(svg)
}
async function raster(svg: Blob) {
  const image = new Image()
  const url = URL.createObjectURL(svg)
  try {
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    const scale = Math.min(
      2,
      8192 / Math.max(image.width, image.height),
      Math.sqrt(16000000 / (image.width * image.height))
    )
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed'))))
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}
export async function downloadDiagram(root: HTMLElement, title: string, format: 'png' | 'svg') {
  const svg = new Blob([portableSvg(root, title)], { type: 'image/svg+xml;charset=utf-8' })
  const link = document.createElement('a')
  link.download = title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 70) + '.' + format
  link.href = URL.createObjectURL(format === 'svg' ? svg : await raster(svg))
  try {
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
}
