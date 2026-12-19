import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { firefox } from 'playwright-core'
import { startPreview } from './preview-harness'

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'mkdp-rendering-'))
const source = [
  '# Reuse', 'marker initial', '', 'Stable paragraph. `example data-source-line="1"`', '',
  '```lua', 'local answer = 42', '```', '',
  '```mermaid', 'graph LR', 'A-->B', '```', '',
  '```chart', '{"type":"bar","data":{"labels":["a"],"datasets":[{"data":[1]}]},"options":{"animation":false}}', '```', '',
  '```dot', 'digraph { a -> b }', '```', '',
  '<pre><code>&lt;span data-source-line="1"&gt;hello&lt;/span&gt;</code></pre>'
].join('\n')
const filename = path.join(sandbox, 'source.md')
fs.writeFileSync(filename, source)
const preview = await startPreview(filename, { render: { disable_sync_scroll: true }, refresh: { debounce: 0, events: ['BufWritePost'] } })
const browser = await firefox.launch({ headless: true })
const page = await browser.newPage()
const requests: string[] = []
page.on('request', request => requests.push(request.url()))
try {
  await page.goto(preview.url)
  await page.waitForSelector('pre.shiki')
  await page.waitForSelector('.mermaid svg')
  await page.waitForSelector('canvas.chartjs')
  await page.waitForSelector('.dot svg')
  await page.evaluate(() => {
    const win = window as unknown as { saved: Element[] }
    win.saved = ['h1', 'pre.shiki', '.mermaid svg', 'canvas.chartjs', '.dot svg']
      .map(selector => document.querySelector(selector)!)
  })
  await preview.nvim.lua('vim.api.nvim_buf_set_lines(0,1,2,false,{"marker changed"});vim.cmd("doautocmd BufWritePost")')
  await page.waitForFunction(() => document.querySelector('#markdown-body')?.textContent?.includes('marker changed'))
  assert.ok(await page.evaluate(() => (window as unknown as { saved: Element[] }).saved.every(node => node.isConnected)),
    'unrelated edits must retain headings, code, chart and both SVGs')
  await preview.nvim.lua('vim.api.nvim_buf_set_lines(0,3,4,false,{...});vim.api.nvim_buf_set_lines(0,1,2,false,{"marker literal"});vim.cmd("doautocmd BufWritePost")', ['Stable paragraph. `example data-source-line="2"`'])
  await page.waitForFunction(() => document.querySelector("#markdown-body")?.textContent?.includes("marker literal"))
  assert.ok(await page.evaluate(() => document.querySelector('p code')?.textContent?.includes('"2"')),
    'literal data-source-line text must update as text, independently of DOM source anchors')
  await preview.nvim.lua('local line, text = ...; vim.api.nvim_buf_set_lines(0,line,line+1,false,{text});vim.api.nvim_buf_set_lines(0,1,2,false,{"marker raw"});vim.cmd("doautocmd BufWritePost")',
    [source.split('\n').length - 1, '<pre><code>&lt;span data-source-line="2"&gt;hello&lt;/span&gt;</code></pre>'])
  await page.waitForFunction(() => document.querySelector('#markdown-body')?.textContent?.includes('marker raw'))
  assert.ok(await page.evaluate(() => document.querySelector('pre:not(.shiki) code')?.textContent?.includes('"2"')),
    'source-line strings in unhighlighted raw HTML code must remain part of its content')
  await preview.nvim.lua('vim.api.nvim_buf_set_lines(0,0,0,false,{""});vim.cmd("doautocmd BufWritePost")')
  await page.waitForFunction(() => document.querySelector('h1')?.getAttribute('data-source-line') === '1')
  assert.ok(await page.evaluate(() => (window as unknown as { saved: Element[] }).saved.every(node => node.isConnected)),
    'line shifts must update anchors without rebuilding unchanged blocks')
  await preview.nvim.lua(`
require('markdown-preview.config').get().render.content_editable = true
vim.api.nvim_buf_set_lines(0,2,3,false,{'marker editable'})
vim.cmd('doautocmd BufWritePost')
`)
  await page.waitForFunction(() => document.querySelector('#markdown-body')?.textContent?.includes('marker editable'))
  assert.ok(await page.evaluate(() => !(window as unknown as { saved: Element[] }).saved[0].isConnected),
    'editable previews must reconcile editor text rather than retaining edited DOM')
  await preview.nvim.lua(`
local config = require('markdown-preview.config').get()
config.render.content_editable = false
config.render.maid = {deterministicIds = true}
vim.api.nvim_buf_set_lines(0,0,-1,false,...)
vim.cmd('doautocmd BufWritePost')
`, [['# Deterministic', 'marker', '', '```mermaid', 'graph LR', 'A-->B', '```', '', '```mermaid', 'graph LR', 'C-->D', '```']])
  await page.waitForFunction(() => document.querySelectorAll('.mermaid svg').length === 2)
  await preview.nvim.lua('vim.api.nvim_buf_set_lines(0,10,11,false,{"C-->E"});vim.cmd("doautocmd BufWritePost")')
  await page.waitForFunction(() => [...document.querySelectorAll('.mermaid svg text, .mermaid svg .nodeLabel')].some(node => node.textContent === 'E'))
  const ids = await page.locator('.mermaid svg').evaluateAll(nodes => nodes.map(node => node.id))
  assert.equal(new Set(ids).size, 2, 'partial redraws must not collide with retained deterministic SVG IDs')
  await preview.nvim.lua(`
require('markdown-preview.config').get().render.maid = {}
vim.api.nvim_buf_set_lines(0,0,-1,false,...)
vim.cmd('doautocmd BufWritePost')
`, [['# Retry', 'marker', '', '```mermaid', 'graph LR', 'A-->B', '```', '', '```mermaid', 'not a diagram', '```']])
  await page.waitForFunction(() => document.querySelector('#markdown-body h1')?.textContent?.trim() === 'Retry' && document.querySelectorAll('.mermaid svg').length === 2)
  await page.evaluate(() => { (window as unknown as { failedSvg: Element | null }).failedSvg = document.querySelectorAll('.mermaid svg')[1] })
  await preview.nvim.lua('vim.api.nvim_buf_set_lines(0,1,2,false,{"marker retry"});vim.cmd("doautocmd BufWritePost")')
  await page.waitForFunction(() => document.querySelectorAll('.mermaid svg').length === 2 && document.querySelectorAll('.mermaid svg')[1] !== (window as unknown as { failedSvg: Element | null }).failedSvg)
  console.log('ok - single-line edits retain rendered blocks, line shifts update anchors, editable views rebuild')
  const katexRequests = () => requests.filter(url => /\/katex-[^/]+\.js(?:\?|$)/.test(url)).length
  const beforeMath = katexRequests()
  await preview.nvim.lua('vim.api.nvim_buf_set_lines(0,0,-1,false,...);vim.cmd("doautocmd BufWritePost")', [[
    '# Math loading', '', 'Literal `$\\ce{H2O}$` and $5.', '',
    '```mermaid', 'graph LR', 'A["$$x^2$$"]-->B[Done]', '```'
  ]])
  await page.waitForSelector('.mermaid svg [role="math"]')
  assert.equal(katexRequests(), beforeMath,
    'code, currency and Mermaid math must not download another Markdown math engine')
  assert.ok(!requests.some(url => /\/mhchem-/.test(url)), 'chemical notation in code must stay literal')
  await preview.nvim.lua('vim.api.nvim_buf_set_lines(0,0,-1,false,...);vim.cmd("doautocmd BufWritePost")', [[
    '# Markdown math', '', '$\\ce{H2O}$', '', '> $$x^2$$'
  ]])
  await page.waitForFunction(() => document.querySelectorAll('#markdown-body .katex').length === 2)
  assert.ok(requests.some(url => /\/mhchem-/.test(url)), 'actual chemical notation must load mhchem')
  assert.ok((await page.locator('#markdown-body').textContent())?.includes('H'), 'chemical notation must render')
  console.log('ok - only parsed Markdown math downloads KaTeX; Mermaid math and literal dollars stay independent')
  await preview.nvim.lua(`
require('markdown-preview.config').get().render.maid = {htmlLabels = true}
vim.api.nvim_buf_set_lines(0,0,-1,false,...)
vim.cmd('doautocmd BufWritePost')
`, [['# HTML labels', '', '```mermaid', 'graph LR', 'A["<b>Bold</b><br/>second"]-->B[Done]', '```']])
  await page.waitForSelector('.mermaid svg foreignObject b')
  assert.equal(await page.locator('.mermaid svg foreignObject b').textContent(), 'Bold')
  await preview.nvim.lua(`
require('markdown-preview.config').get().render.maid = {htmlLabels = false}
vim.cmd('doautocmd BufWritePost')
`)
  await page.waitForFunction(() => !document.querySelector('.mermaid svg foreignObject') &&
    document.querySelector('.mermaid svg')?.textContent?.includes('Bold'))
  console.log('ok - Mermaid 13 HTML labels opt in and return to SVG text after changing options')
} finally {
  await page.close()
  await browser.close()
  await preview.stop()
  fs.rmSync(sandbox, { recursive: true, force: true })
}
