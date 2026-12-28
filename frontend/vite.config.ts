import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Where the dev server proxies API calls. Defaults to a locally running
// backend; override with VITE_PROXY_TARGET when the API lives elsewhere.
const apiTarget = process.env.VITE_PROXY_TARGET || 'http://localhost:8000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      'buffer/': 'buffer',
      'buffer': 'buffer',
      'stream': 'stream-browserify',
      'util': 'util',
      'process': 'process/browser',
    },
  },
  define: {
    global: 'window',
    'process.env': {},
  },
  build: {
    // The licence texts of all packages in the app, which must go with every copy of it.
    license: { fileName: 'third-party-licenses.txt' },
  },
  test: {
    setupFiles: './src/testing/setup.ts',
  },
  server: {
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/auth': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
})
