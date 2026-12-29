import { defineConfig } from 'vite';

export default defineConfig({
  root: 'web',
  build: { outDir: '../dist/web', emptyOutDir: true },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:' + (process.env.PORT || 3000),
        configure(proxy) {
          // A cancelled browser fetch must also close the API request in development.
          proxy.on('proxyReq', (upstream, _request, response) => {
            response.once('close', () => {
              if (!response.writableEnded) upstream.destroy();
            });
          });
        },
      },
    },
  },
});
