import type { MarkdownIt } from 'markdown-it'
import type { RendererRule as RenderRule } from 'markdown-it'

export function getFenceRenderer(md: MarkdownIt): RenderRule {
  const fence = md.renderer.rules.fence
  if (fence) {
    return fence.bind(md.renderer)
  }

  return (tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options)
}
