const ALLOWED_TAGS = new Set([
  'P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4',
  'BLOCKQUOTE', 'DIV', 'SPAN'
])

export function sanitizeRichHtml(input) {
  const raw = String(input ?? '')
  if (typeof DOMParser === 'undefined') {
    return raw.replace(/<[^>]*>/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }
  const doc = new DOMParser().parseFromString(`<div id="root">${raw}</div>`, 'text/html')
  const root = doc.getElementById('root')
  if (!root) return ''

  const cleanNode = node => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 1) {
        if (!ALLOWED_TAGS.has(child.tagName)) {
          child.replaceWith(...child.childNodes)
          continue
        }
        for (const attribute of [...child.attributes]) {
          child.removeAttribute(attribute.name)
        }
        cleanNode(child)
      } else if (child.nodeType === 8) {
        child.remove()
      }
    }
  }

  cleanNode(root)
  return root.innerHTML
}

export function stripHtml(input) {
  const raw = String(input ?? '')
  if (typeof DOMParser === 'undefined') return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  const doc = new DOMParser().parseFromString(raw, 'text/html')
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim()
}

export function richExcerpt(input, maxLength = 100) {
  const text = stripHtml(input)
  if (text.length <= maxLength) return text
  return `${text.slice(0, maxLength - 1).trimEnd()}…`
}
