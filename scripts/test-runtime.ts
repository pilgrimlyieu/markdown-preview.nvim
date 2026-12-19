import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { firefox } from 'playwright-core'
import { repositoryRoot, startPreview } from './preview-harness'

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'mkdp-runtime-'))
for (const name of ['lua', 'plugin', 'app/_static', 'package.json']) fs.cpSync(path.join(repositoryRoot, name), path.join(sandbox, name), { recursive: true })
execFileSync('tar', ['-xzf', path.join(repositoryRoot, 'dist/markdown-preview.tar.gz'), '-C', path.join(sandbox, 'app')])
assert.ok(!fs.existsSync(path.join(sandbox, 'node_modules')))
const filename = path.join(sandbox, 'preview.md')
fs.writeFileSync(filename, '# Runtime\n\n```typescript\nconst answer: number = 42\n```\n\n$x^2$\n\n```mermaid\ngraph LR\nA-->B\n```\n\n```dot\ndigraph { a -> b }\n```\n')
fs.appendFileSync(filename, '\n```mermaid\nsequenceDiagram\nAlice->>Bob: 你好\nBob-->>Alice: Reply\n```\n\n```mermaid\ngraph LR\nM["$$x^2+y^2=z^2$$"] --> N["Formula"]\n```\n\n```mermaid\nclassDiagram\nclass Thing {\n +String name\n}\n```\n')
const launcher = path.join(sandbox, 'lua/markdown-preview/server.lua')
const original = fs.readFileSync(launcher, 'utf8')
const browser = await firefox.launch({ headless: true })
try {
  for (const runtime of ['node', 'bun']) {
    fs.writeFileSync(launcher, original.replace('ipairs({ "bun", "node" })', `ipairs({ "${runtime}" })`))
    const preview = await startPreview(filename, {}, sandbox, sandbox)
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    try {
      await page.goto(preview.url)
      await page.waitForSelector('pre span')
      await page.waitForSelector('.katex')
      await page.waitForFunction(() => document.querySelectorAll('.mermaid svg').length === 4)
      await page.waitForSelector('.mermaid svg [role="math"]')
      await page.waitForSelector('.dot svg')
      assert.deepEqual(errors, [])
      console.log(`ok - packaged ${runtime} runtime renders code, math, Mermaid flow/sequence/class/math and Graphviz without node_modules`)
    } finally {
      await page.close()
      await preview.stop()
    }
  }
} finally {
  await browser.close()
  fs.rmSync(sandbox, { recursive: true, force: true })
}
