import type { StateBlock } from 'markdown-it'
import type { MarkdownIt } from 'markdown-it'

// Hiding front matter does not require parsing it into application data.
export const meta = () => (md: MarkdownIt) => {
  md.block.ruler.before('code', 'meta', (state: StateBlock, start: number, end: number, silent: boolean) => {
    if (start !== 0 || state.blkIndent !== 0 || state.tShift[start] !== 0) return false
    const line = (n: number) => state.src.slice(state.bMarks[n], state.eMarks[n])
    if (line(start) !== '---') return false
    let close = start + 1
    while (close < end && !/^(?:---|\.\.\.)$/.test(line(close))) close++
    // An unclosed thematic break must not hide the rest of the document.
    if (close === end) return false
    if (!silent) state.line = close + 1
    return true
  }, { alt: [] })
}
