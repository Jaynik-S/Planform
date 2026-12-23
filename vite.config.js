import { defineConfig } from 'vite'

const PRODUCTION_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'none'",
  "font-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

const productionSecurityMeta = {
  name: 'production-security-meta',
  apply: 'build',
  transformIndexHtml(html) {
    const tags = [
      `    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`,
      `    <meta name="referrer" content="no-referrer" />`,
    ].join('\n')
    return html.replace(/(<meta\s+charset=["']utf-8["']\s*\/?>)/i, `$1\n${tags}`)
  },
}

export default defineConfig({
  base: './',
  plugins: [productionSecurityMeta],
})
