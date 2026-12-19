import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { repositoryRoot } from './preview-harness'

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'mkdp-install-'))
for (const name of ['lua', 'plugin', 'src', 'app/src', 'app/_static', 'package.json', 'bun.lock', 'tsconfig.json', 'app/tsconfig.json', 'app/vite.config.mts', 'scripts/build-server.ts', 'scripts/package-runtime.ts']) {
  fs.cpSync(path.join(repositoryRoot, name), path.join(sandbox, name), { recursive: true })
}
let downloads = 0
let fail = false
const archive = fs.readFileSync(path.join(repositoryRoot, 'dist/markdown-preview.tar.gz'))
const server = http.createServer((_req, res) => {
  downloads++
  res.writeHead(fail ? 404 : 200)
  res.end(fail ? 'not released' : archive)
})
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/runtime.tar.gz`
async function lua(body: string) {
  const script = path.join(sandbox, 'test.lua')
  fs.writeFileSync(script, `
vim.opt.runtimepath:append(${JSON.stringify(sandbox)})
local system = vim.system
vim.system = function(args, opts, callback)
  if args[1] == 'curl' then args[#args] = ${JSON.stringify(url)} end
  return system(args, opts, callback)
end
local install = require('markdown-preview.install')
${body}
vim.cmd('qa!')
`)
  const child = spawn('nvim', ['--headless', '-u', 'NONE', '-i', 'NONE', '-n', '-l', script])
  let output = ''
  child.stdout.on('data', data => { output += data })
  child.stderr.on('data', data => { output += data })
  const code = await new Promise(resolve => child.on('close', resolve))
  assert.equal(code, 0, output)
}
try {
  await lua(`
assert(not install.available())
local resumed = 0
local callback = function(ok) assert(ok); resumed = resumed + 1 end
install.ensure(callback)
install.ensure(callback)
assert(vim.wait(15000, function() return resumed == 2 end, 20))
assert(install.available())
`)
  assert.equal(downloads, 1, 'simultaneous requests must share a download')
  const oldServer = fs.readFileSync(path.join(sandbox, 'app/lib/main.js'))
  const oldIndex = fs.readFileSync(path.join(sandbox, 'app/out/index.html'))
  // Closing before the shared download finishes must remove its autocmds and
  // must not reopen a preview when the installer invokes its callback.
  fs.renameSync(path.join(sandbox, 'app/lib'), path.join(sandbox, 'app/saved-lib'))
  fs.renameSync(path.join(sandbox, 'app/out'), path.join(sandbox, 'app/saved-out'))
  fs.writeFileSync(path.join(sandbox, 'pending.md'), '# Pending\n')
  await lua(`
vim.cmd('edit ' .. vim.fn.fnameescape(${JSON.stringify(path.join(sandbox, 'pending.md'))}))
local preview = require('markdown-preview.preview')
local bufnr = vim.api.nvim_get_current_buf()
preview.open()
assert(preview.is_active())
preview.stop()
assert(not preview.is_active())
local ok, commands = pcall(vim.api.nvim_get_autocmds, {group = 'markdown-preview.' .. bufnr})
assert(not ok or #commands == 0)
assert(vim.wait(15000, function() return install.available() end, 20))
assert(not preview.is_active())
`)
  assert.deepEqual(fs.readFileSync(path.join(sandbox, 'app/lib/main.js')), oldServer)
  fail = true
  await lua(`assert(not pcall(install.run)); assert(install.available())`)
  assert.deepEqual(fs.readFileSync(path.join(sandbox, 'app/lib/main.js')), oldServer)
  assert.deepEqual(fs.readFileSync(path.join(sandbox, 'app/out/index.html')), oldIndex)
  const manifestPath = path.join(sandbox, 'app/runtime.json')
  const originalManifest = fs.readFileSync(manifestPath)
  const mismatched = JSON.parse(originalManifest.toString())
  mismatched.version = '0.0.0'
  fs.writeFileSync(manifestPath, JSON.stringify(mismatched))
  await lua(`
vim.cmd('edit ' .. vim.fn.fnameescape(${JSON.stringify(path.join(sandbox, 'pending.md'))}))
local preview = require('markdown-preview.preview')
local bufnr = vim.api.nvim_get_current_buf()
preview.open()
assert(vim.wait(15000, function() return not preview.is_active() end, 20))
local ok, commands = pcall(vim.api.nvim_get_autocmds, {group = 'markdown-preview.' .. bufnr})
assert(not ok or #commands == 0)
`)
  fs.writeFileSync(manifestPath, originalManifest)
  fail = false
  await lua(`
local rename = vim.uv.fs_rename
vim.uv.fs_rename = function(from, to)
  if from:match('/out$') and to == ${JSON.stringify(path.join(sandbox, 'app/out'))} then return nil, 'injected rename failure' end
  return rename(from, to)
end
assert(not pcall(install.run)); assert(install.available())
`)
  assert.deepEqual(fs.readFileSync(path.join(sandbox, 'app/lib/main.js')), oldServer)
  assert.deepEqual(fs.readFileSync(path.join(sandbox, 'app/out/index.html')), oldIndex)
  fs.appendFileSync(path.join(sandbox, 'lua/markdown-preview/config.lua'), '\n-- different source\n')
  await lua(`assert(not pcall(install.run)); assert(install.available())`)
  assert.deepEqual(fs.readFileSync(path.join(sandbox, 'app/lib/main.js')), oldServer)
  assert.ok(!fs.readdirSync(path.join(sandbox, 'app')).some(name => name.startsWith('.install-')))
  console.log('ok - shared download, source matching, failed download and atomic rollback preserve the runtime')
} finally {
  await new Promise<void>(resolve => server.close(() => resolve()))
  fs.rmSync(sandbox, { recursive: true, force: true })
}
