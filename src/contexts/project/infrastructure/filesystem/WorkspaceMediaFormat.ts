import type { WorkspaceMediaType } from '../../application/dto/WorkspaceFiles'

const png = Buffer.from('89504e470d0a1a0a', 'hex')

export function workspaceMediaType(header: Buffer, path: string): WorkspaceMediaType | undefined {
  const prefix = header.toString('latin1', 0, 12)
  if (header.subarray(0, png.length).equals(png)) return 'image/png'
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'image/jpeg'
  if (prefix.startsWith('GIF87a') || prefix.startsWith('GIF89a')) return 'image/gif'
  if (prefix.startsWith('RIFF') && prefix.endsWith('WEBP')) return 'image/webp'
  if (prefix.slice(4, 8) === 'ftyp') {
    const end = Math.min(header.length, header.readUInt32BE(0))
    for (let offset = 8; offset + 4 <= end; offset += 4)
      if (offset !== 12 && /^(avif|avis)$/.test(header.toString('latin1', offset, offset + 4)))
        return 'image/avif'
  }
  if (/^%PDF-\d\./.test(prefix)) return 'application/pdf'
  if (prefix.startsWith('BM') && /\.bmp$/i.test(path)) return 'image/bmp'
  if (prefix.startsWith('\x00\x00\x01\x00') && /\.ico$/i.test(path)) return 'image/x-icon'
  return undefined
}
