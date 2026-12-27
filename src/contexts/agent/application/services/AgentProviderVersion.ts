// CLI banners can contain the product name and build metadata. Never send a raw
// banner or an arbitrary registry field to the settings surface.
export function providerVersion(input: string | null): string | null {
  const match = input
    ?.slice(0, 4096)
    .match(
      /(?:^|[^\w.])v?(\d{1,12}\.\d{1,12}\.\d{1,12}(?:-[a-z0-9-]+(?:\.[a-z0-9-]+)*)?)(?=$|[+\s(),])/i
    )
  const value = match?.[1]
  return value && value.length <= 64 ? value : null
}

/** Both inputs are normalized release versions. Numeric prerelease suffixes compare numerically. */
export function newerProviderVersion(current: string, candidate: string): boolean {
  const [left, leftTag] = current.split(/-(.*)/)
  const [right, rightTag] = candidate.split(/-(.*)/)
  const fields = (v: string) => v.split('.').map(Number)
  const a = fields(left!)
  const b = fields(right!)
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return b[i]! > a[i]!
  }
  if (!leftTag || !rightTag) return Boolean(leftTag && !rightTag)
  const oldParts = leftTag.split('.')
  const newParts = rightTag.split('.')
  for (let i = 0; i < Math.min(oldParts.length, newParts.length); i++) {
    const oldPart = oldParts[i]!
    const newPart = newParts[i]!
    if (oldPart === newPart) continue
    const oldNumeric = /^\d+$/.test(oldPart)
    const newNumeric = /^\d+$/.test(newPart)
    if (oldNumeric !== newNumeric) return oldNumeric
    return oldNumeric ? BigInt(newPart) > BigInt(oldPart) : newPart > oldPart
  }
  return newParts.length > oldParts.length
}
