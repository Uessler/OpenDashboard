import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const backendTarget = process.env.VITE_BACKEND_URL ?? 'http://localhost:8080';
const mcpTarget = process.env.VITE_MCP_URL ?? 'http://localhost:3100';

const proxyEntry = {
  target: backendTarget,
  xfwd: true,
};

const mcpProxyEntry = {
  target: mcpTarget,
  xfwd: true,
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|react-router)[\\/]/,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': proxyEntry,
      '^/mcp$': mcpProxyEntry,
      '/oauth2': proxyEntry,
      '/login/oauth2': proxyEntry,
      '/logout': proxyEntry,
    },
  },
});
