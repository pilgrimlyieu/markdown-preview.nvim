import { defineConfig } from 'vite'

export default defineConfig({
  base: '/',
  publicDir: 'public',
  worker: { format: 'es' },
  plugins: [{
    name: 'katex-woff2',
    enforce: 'pre',
    transform(source, id) {
      if (!id.replace(/\\/g, '/').includes('/katex/') || !id.endsWith('.css')) return
      return source.replace(/src:([^;}]+)/g, (original, fonts: string) => {
        const woff2 = fonts.split(',').find(font => font.includes('.woff2'))
        return woff2 ? `src:${woff2}` : original
      })
    }
  }],
  build: {
    outDir: 'out',
    emptyOutDir: true,
    assetsDir: 'assets',
    target: 'es2020'
  }
})
