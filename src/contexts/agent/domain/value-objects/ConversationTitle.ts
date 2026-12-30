/** Only a short, single-line display label may leave the Provider boundary. */
export function conversationTitle(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4096) return
  const text = value.replace(/\s+/gu, ' ').trim()
  if (
    !text ||
    /[\p{Cc}\p{Bidi_Control}]/u.test(text) ||
    /^(?:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{5,12}(?:\.\.\.)?|ses_[a-z0-9_-]{8,}|\[Pasted (?:text|image).*\])$/i.test(
      text
    ) ||
    /^(?:[a-z]:[\\/]|~?[\\/]|file:\/\/)/i.test(text)
  )
    return
  const characters = Array.from(text)
  return characters.length > 200 ? characters.slice(0, 199).join('') + '…' : text
}
