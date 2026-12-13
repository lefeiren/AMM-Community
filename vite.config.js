import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Prevent the offline release from sending data or loading a CDN, even on file://.
const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'"
export default defineConfig({
  base: './',
  publicDir: false,
  envDir: false,
  server: { host: '127.0.0.1' },
  build: { sourcemap: false },
  plugins: [
    viteSingleFile(),
    {
      name: 'offline-only',
      apply: 'build',
      transformIndexHtml(html) {
        return html.replace(
          '<head>',
          '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">',
        )
      },
    },
  ],
})
