import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Strict Content-Security-Policy for the production build only: connect-src 'none'
// means the page technically cannot send data anywhere.
const csp = (): Plugin => ({
  name: 'inject-csp',
  apply: 'build',
  transformIndexHtml(html) {
    const policy =
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
      "connect-src 'none'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";
    return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
  },
});

// base: './' keeps every asset path relative, so the same build works on
// Cloudflare Pages (root) and GitHub Pages (/<repo>/ sub-path).
export default defineConfig({
  base: './',
  plugins: [react(), csp()],
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 1200 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
} as any);
