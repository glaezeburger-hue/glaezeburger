import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/spa/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      scope: '/',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'GLÆZE Burger POS',
        short_name: 'GLÆZE POS',
        description: 'Aplikasi Kasir & Layar Dapur Offline-First GLÆZE Burger',
        theme_color: '#0A56C8',
        background_color: '#F8FAFC',
        display: 'standalone',
        orientation: 'landscape',
        start_url: '/pos',
        scope: '/',
        lang: 'id',
        icons: [
          {
            src: '/images/icons/icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/images/icons/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        navigateFallback: '/spa/index.html',
        navigateFallbackAllowlist: [
          /^\/$/,
          /^\/(pos|kds|orders|shift|vouchers|products|variations|addons|inventory|expenses|reports|users|branches|import|settings|login)(\/|$)/,
        ],
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/up$/,
          /^\/storage\//,
          /^\/legacy(\/|$)/,
          /^\/dashboard(\/|$)/,
          /^\/finance(\/|$)/,
          /^\/raw-materials(\/|$)/,
          /^\/transactions(\/|$)/,
          /^\/pos\/shift(\/|$)/,
          /^\/pos\/(checkout|qris|refresh-stock|vouchers)/,
          /^\/spa\//,
          /^\/build\//,
          /^\/images\//,
        ],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/storage/') || url.hostname.endsWith('.r2.dev'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'glaeze-product-images',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 7 * 24 * 60 * 60,
              },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: '../public/spa',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          charts: ['recharts'],
          db: ['dexie', 'dexie-react-hooks'],
          query: ['@tanstack/react-query', 'zustand', 'zod'],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/storage': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});
