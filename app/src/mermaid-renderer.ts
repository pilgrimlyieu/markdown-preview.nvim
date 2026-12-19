import mermaid from 'mermaid'
import math from '@mermaid-js/plugin-math'
import icons from '@mermaid-js/plugin-icons/loader'
import interactions from '@mermaid-js/plugin-interactions/loader'
import handDrawn from '@mermaid-js/plugin-hand-drawn/loader'
import { createHtmlLabelsLoader } from '@mermaid-js/plugin-html-labels/loader'

// All built-in diagram types remain available. Optional features use Mermaid's
// lazy loaders; ordinary labels use the new SVG text rendering.
const ready = mermaid.registerPlugins([
  math, icons, interactions, handDrawn,
  createHtmlLabelsLoader({ defaultEnabled: false, secure: true })
]).then(() => mermaid)

export default function loadMermaid() { return ready }
