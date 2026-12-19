import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'

const root = path.resolve(import.meta.dir, '..')
const app = path.join(root, 'app')
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const sources: Record<string, string> = {}
function collect(relative: string) {
  const file = path.join(root, relative)
  if (fs.statSync(file).isDirectory()) {
    for (const name of fs.readdirSync(file).sort()) collect(`${relative}/${name}`)
  } else if ((/\.(?:lua|[cm]?ts|json|css|js)$/.test(relative) || relative === 'bun.lock')) {
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
    sources[relative] = createHash('sha256').update(text).digest('hex')
  }
}
for (const entry of ['lua', 'plugin', 'src', 'app/src', 'app/_static', 'package.json', 'bun.lock', 'tsconfig.json', 'app/tsconfig.json', 'app/vite.config.mts', 'scripts/build-server.ts', 'scripts/package-runtime.ts']) collect(entry)
for (const file of ['lib/main.js', 'out/index.html']) {
  if (!fs.existsSync(path.join(app, file))) throw new Error(`Build ${file} before packaging`)
}
const manifest = JSON.stringify({ version, sources })
if (process.argv.includes('--archive')) {
  const built = fs.readFileSync(path.join(app, 'runtime.json'), 'utf8').trim()
  if (built !== manifest) throw new Error('Sources changed since the build; run bun run build-local again')
} else {
  fs.writeFileSync(path.join(app, 'runtime.json'), manifest + '\n')
}

if (process.argv.includes('--archive')) {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'mkdp-package-'))
  try {
    fs.mkdirSync(path.join(stage, 'lib'))
    fs.copyFileSync(path.join(app, 'lib/main.js'), path.join(stage, 'lib/main.js'))
    fs.cpSync(path.join(app, 'out'), path.join(stage, 'out'), { recursive: true })
    fs.copyFileSync(path.join(app, 'runtime.json'), path.join(stage, 'runtime.json'))
    fs.copyFileSync(path.join(root, 'LICENSE'), path.join(stage, 'LICENSE'))
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true })
    const archive = path.join(root, 'dist/markdown-preview.tar.gz')
    execFileSync('tar', ['-czf', archive, '-C', stage, 'lib', 'out', 'runtime.json', 'LICENSE'])
    fs.writeFileSync(archive + '.sha256', createHash('sha256').update(fs.readFileSync(archive)).digest('hex') + '  markdown-preview.tar.gz\n')
    console.log(`Runtime archive: ${fs.statSync(archive).size} bytes`)
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}
