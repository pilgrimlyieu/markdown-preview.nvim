import type { MarkdownIt } from 'markdown-it'
import type { Viz } from '@viz-js/viz'
import { getFenceRenderer } from './markdown-it-utils'
import { escape } from './utils'

const dot = (md: MarkdownIt) => {
  const renderFence = getFenceRenderer(md)
  md.renderer.rules.fence = (tokens, idx, options, env, slf) => {
    const token = tokens[idx]
    try {
      if (token.info && (token.info.trim() === 'dot' || token.info.trim() === 'graphviz')) {
        const code = token.content.trim()
        return `<div class="dot">${escape(code)}</div>`
      }
    } catch (e) {
      console.error(`Parse dot Error: `, e)
    }
    return renderFence(tokens, idx, options, env, slf)
  }
}

let vizInstance: Promise<Viz> | null = null

export const renderDot = async (nodes: Iterable<HTMLElement>) => {
  const list = [...nodes]
  if (!list.length) {
    return
  }

  // Graphviz is a megabyte of WebAssembly, so it only loads once a document
  // actually contains a dot block.
  if (!vizInstance) {
    vizInstance = import('@viz-js/viz').then(({ instance }) => instance()).catch(error => {
      vizInstance = null
      throw error
    })
  }
  const viz = await vizInstance

  list.forEach(item => {
    if (!item.isConnected) return
    try {
      const element = viz.renderSVGElement(item.textContent || '')
      item.textContent = ''
      item.appendChild(element)
    } catch (e) {
      console.error(`Parse dot Error: ${e}`)
    }
  })
}

export default dot
