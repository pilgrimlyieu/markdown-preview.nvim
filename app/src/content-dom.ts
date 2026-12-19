// Remember only enhanced blocks' original markup: their live DOM can become
// SVG/canvas/highlighted spans. Ordinary paragraphs need no persistent cache.
const originals = new WeakMap<Node, string>()
const enhanced = 'pre, .mermaid, .dot, .plantuml-diagram, .sequence-diagrams, .flowchart, canvas.chartjs'
function markup(node: Node): string {
  if (!(node instanceof Element)) return `${node.nodeType}:${node.textContent || ''}`
  if (node.querySelector('[data-source-line]')) {
    const copy = node.cloneNode(true) as Element
    copy.removeAttribute('data-source-line')
    for (const anchor of copy.querySelectorAll('[data-source-line]')) anchor.removeAttribute('data-source-line')
    return copy.outerHTML
  }
  // Compare actual attributes; strings in code, comments, scripts and styles
  // must remain intact. Most ordinary blocks need no deep clone.
  const attrs = [...node.attributes].filter(attr => attr.name !== 'data-source-line')
    .map(attr => [attr.name, attr.value]).sort((a, b) => a[0].localeCompare(b[0]))
  return JSON.stringify([node.namespaceURI, node.localName, attrs, node.innerHTML])
}

function anchors(node: Node): Element[] {
  if (!(node instanceof Element)) return []
  return [...(node.hasAttribute('data-source-line') ? [node] : []), ...node.querySelectorAll('[data-source-line]')]
}

export function invalidateContent(parent: HTMLElement, node: Node) {
  while (node.parentNode && node.parentNode !== parent) node = node.parentNode
  originals.delete(node)
}

export function updateContent(parent: HTMLElement, fragment: DocumentFragment, reuse: boolean) {
  const incoming = [...fragment.childNodes]
  const enhancedRoots = new Set<Node>()
  for (const block of fragment.querySelectorAll(enhanced)) {
    let node: Node = block
    while (node.parentNode && node.parentNode !== fragment) node = node.parentNode
    enhancedRoots.add(node)
  }
  for (const node of enhancedRoots) {
    const key = markup(node)
    if (key.length <= 256 * 1024) originals.set(node, key)
  }
  if (!reuse) {
    parent.replaceChildren(fragment)
    return
  }
  const existing = [...parent.childNodes]
  const same = (old: Node, next: Node) => originals.has(old)
    ? originals.get(old) === originals.get(next)
    : old.isEqualNode(next)
  let start = 0
  let oldEnd = existing.length
  let newEnd = incoming.length
  while (start < oldEnd && start < newEnd && same(existing[start], incoming[start])) start++
  while (oldEnd > start && newEnd > start && same(existing[oldEnd - 1], incoming[newEnd - 1])) {
    oldEnd--
    newEnd--
  }
  const candidates = new Map<string, Node[]>()
  for (const node of existing.slice(start, oldEnd)) {
    const key = originals.get(node) ?? markup(node)
    const list = candidates.get(key) || []
    list.push(node)
    candidates.set(key, list)
  }
  const desired = incoming.map((node, index) => {
    const key = originals.get(node) ?? (index >= start && index < newEnd ? markup(node) : '')
    const previousNode = index < start ? existing[index]
      : index >= newEnd ? existing[oldEnd + index - newEnd]
      : candidates.get(key)?.shift()
    const previous = previousNode
    if (previous) {
      if (previous.isEqualNode(node)) return previous
      const oldAnchors = anchors(previous)
      const newAnchors = anchors(node)
      if (oldAnchors.length === newAnchors.length) {
        for (let i = 0; i < oldAnchors.length; i++) {
          const line = newAnchors[i].getAttribute('data-source-line')!
          if (oldAnchors[i].getAttribute('data-source-line') !== line) oldAnchors[i].setAttribute('data-source-line', line)
        }
        return previous
      }
    }
    return node
  })
  // Remove discarded nodes before ordering, so one changed paragraph does not
  // force every following sibling to move around a stale cursor.
  const retained = new Set(desired)
  for (const node of [...parent.childNodes]) if (!retained.has(node)) node.remove()
  let cursor = parent.firstChild
  for (const node of desired) {
    if (node === cursor && cursor) cursor = cursor.nextSibling
    else parent.insertBefore(node, cursor)
  }
}
