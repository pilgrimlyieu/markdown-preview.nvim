local util = require("markdown-preview.util")
local uv = vim.uv or vim.loop
local M = {}
local waiting

local function read(filename)
  local file, err = io.open(filename, "rb")
  if not file then error(err) end
  local text = file:read("*a")
  file:close()
  return text
end

local function version()
  return vim.json.decode(read(vim.fs.joinpath(util.root, "package.json"))).version
end

function M.available()
  local app = vim.fs.joinpath(util.root, "app")
  if vim.fn.filereadable(app .. "/lib/main.js") == 0 or vim.fn.filereadable(app .. "/out/index.html") == 0 then
    return false
  end
  if vim.fn.filereadable(app .. "/runtime.json") == 1 then
    local ok, current = pcall(function() return vim.json.decode(read(app .. "/runtime.json")).version == version() end)
    return ok and current
  end
  return true -- Existing local builds remain usable.
end

local function validate(stage, expected)
  local manifest = vim.json.decode(read(stage .. "/runtime.json"))
  assert(manifest.version == expected, "The runtime version does not match the plugin")
  assert(type(manifest.sources) == "table" and manifest.sources["package.json"], "Missing source manifest")
  for filename, hash in pairs(manifest.sources) do
    assert(not filename:match("^[/\\]") and not filename:match("%.%."), "Invalid source manifest path")
    local text = read(vim.fs.joinpath(util.root, filename)):gsub("\r\n", "\n")
    assert(vim.fn.sha256(text) == hash, "Runtime source mismatch: " .. filename .. "; install a published tag")
  end
  assert(vim.fn.filereadable(stage .. "/lib/main.js") == 1, "Missing runtime server")
  assert(vim.fn.filereadable(stage .. "/out/index.html") == 1, "Missing preview page")
end

local function commit(stage, app)
  local moved, backups = {}, {}
  local ok, err = pcall(function()
    for _, name in ipairs({ "lib", "out", "runtime.json" }) do
      if uv.fs_stat(app .. "/" .. name) then
        assert(uv.fs_rename(app .. "/" .. name, stage .. "/old-" .. name))
        backups[#backups + 1] = name
      end
      assert(uv.fs_rename(stage .. "/" .. name, app .. "/" .. name))
      moved[#moved + 1] = name
    end
  end)
  if not ok then
    for _, name in ipairs(moved) do vim.fn.delete(app .. "/" .. name, "rf") end
    for _, name in ipairs(backups) do
      local restored, why = uv.fs_rename(stage .. "/old-" .. name, app .. "/" .. name)
      if not restored then error(tostring(err) .. "; recovery files remain at " .. stage .. ": " .. tostring(why)) end
    end
    error(err)
  end
end

-- One download serves simultaneous opens; all callbacks resume on Neovim's
-- main loop. No process or build tool is added to the public preview options.
function M.ensure(callback, force)
  if not force and M.available() then callback(true); return end
  if waiting then waiting[#waiting + 1] = callback; return end
  waiting = { callback }
  local app = vim.fs.joinpath(util.root, "app")
  local stage
  local function finish(ok, err, keep)
    if stage and not keep then vim.fn.delete(stage, "rf") end
    local callbacks = waiting
    waiting = nil
    if not ok then util.error("runtime install failed: " .. tostring(err)) end
    for _, resume in ipairs(callbacks) do resume(ok) end
  end
  local ok, expected = pcall(version)
  if not ok then finish(false, expected); return end
  for _, command in ipairs({ "curl", "tar" }) do
    if vim.fn.executable(command) == 0 then finish(false, "missing " .. command); return end
  end
  vim.fn.mkdir(app, "p")
  stage = uv.fs_mkdtemp(app .. "/.install-XXXXXX")
  if not stage then finish(false, "cannot create installation directory"); return end
  local archive = stage .. "/runtime.tar.gz"
  local url = "https://github.com/pilgrimlyieu/markdown-preview.nvim/releases/download/v" .. expected .. "/markdown-preview.tar.gz"
  vim.system({ "curl", "--fail", "--location", "--silent", "--show-error", "--max-time", "90", "--retry", "2", "--output", archive, url }, { text = true }, function(result)
    vim.schedule(function()
      if result.code ~= 0 then finish(false, result.stderr); return end
      vim.system({ "tar", "-xzf", archive, "-C", stage }, { text = true }, function(extracted)
        vim.schedule(function()
          if extracted.code ~= 0 then finish(false, extracted.stderr); return end
          local valid, why = pcall(validate, stage, expected)
          if not valid then finish(false, why); return end
          local installed, failure = pcall(commit, stage, app)
          finish(installed, failure, not installed and tostring(failure):find("recovery files remain", 1, true))
        end)
      end)
    end)
  end)
end

-- Suitable for a plugin manager's build hook; vim.wait continues processing
-- events while the download runs. Normal preview opens use ensure asynchronously.
function M.run()
  local done, installed = false, false
  M.ensure(function(ok) done, installed = true, ok end, true)
  assert(vim.wait(300000, function() return done end, 20) and installed, "Could not install markdown-preview runtime")
end

return M
