import { Neovim, VimValue } from '@chemzqm/neovim'

import { BufferId, OpenEvent, PreviewPayload } from './app-contract'
import type { FileTreeOptions } from './project-contract'

/**
 * Calls into the editor. Every entry point lives in
 * `lua/markdown-preview/rpc.lua`, so this file is the whole server-to-editor
 * contract.
 */
const invoke = (nvim: Neovim, method: string, args: VimValue[]) =>
  nvim.lua(`return require("markdown-preview.rpc").${method}(...)`, args)

export const echoError = (nvim: Neovim, lines: string[]) =>
  invoke(nvim, 'error', [lines]).catch(() => {
    // The editor is the thing we report errors to, so there is nowhere left to go.
  })

export const openUrl = (nvim: Neovim, url: string, { bufnr, requestId }: OpenEvent) =>
  invoke(nvim, 'open_url', [url, Number(bufnr), requestId])

export const serverReady = async (nvim: Neovim) =>
  invoke(nvim, 'server_ready', [await nvim.channelId])

export const previewPayload = async (
  nvim: Neovim,
  bufnr: BufferId,
  includeContent: boolean
) => await invoke(nvim, 'payload', [Number(bufnr), includeContent]) as PreviewPayload

export const previewDocument = async (nvim: Neovim, bufnr: BufferId, filename: string) =>
  await invoke(nvim, 'document', [Number(bufnr), filename]) as { path: string | null, payload: PreviewPayload }

export const projectContext = async (nvim: Neovim, bufnr: BufferId) =>
  await invoke(nvim, 'project', [Number(bufnr)]) as { root: string, options?: FileTreeOptions } | null

export const projectDocument = async (
  nvim: Neovim, bufnr: BufferId, filename: string, maxBytes: number, text: boolean
) => await invoke(nvim, 'document', [Number(bufnr), filename, { maxBytes, text }]) as
  | { source: true, path: null }
  | { source?: false, path: string, payload: PreviewPayload, tooLarge?: number }
