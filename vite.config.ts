import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'development-preview-entry',
      apply: 'serve',
      transformIndexHtml(_html, context) {
        if (context.path !== '/index.html') return;
        // Include the preview's startup imports in the document load, like the phone mockups.
        return [{
          tag: 'script', attrs: { type: 'module', src: '/src/Preview.tsx' }, injectTo: 'head',
        }];
      },
    },
    {
      name: 'offline-content-security-policy',
      apply: 'build',
      transformIndexHtml() {
        return [{
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: "default-src 'self'; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'",
          },
          injectTo: 'head-prepend',
        }];
      },
    },
  ],
});
