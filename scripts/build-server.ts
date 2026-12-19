import path from 'node:path'

const root = path.resolve(import.meta.dir, '..')
const result = await Bun.build({
  entrypoints: [path.join(root, 'src/main.ts')],
  outdir: path.join(root, 'app/lib'),
  target: 'node',
  format: 'cjs',
  minify: true,
  naming: 'main.js'
})
if (!result.success) throw new AggregateError(result.logs, 'Server build failed')
console.log(`Standalone server: ${result.outputs[0].size} bytes`)
