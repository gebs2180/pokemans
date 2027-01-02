/// <reference lib="dom" />
/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Opening the app, in the service worker, which gets this function's source text: it can use nothing from this file.
 *
 * Asks the server for the page first, so a deploy shows at once: the saved page would run the old version until the next
 * visit. It falls back to the saved page, whose scripts are saved with it, unless the new page and every script it starts
 * with arrive within 3 seconds: a page whose scripts stall is blank.
 */
async function freshPage({ request }: { request: Request }) {
  const fromServer = async () => {
    // Past the browser's own cache, which may keep an old page under any address but "/".
    const page = await fetch(request, { cache: 'no-cache' })
    if (!page.ok && page.type !== 'opaqueredirect') throw new Error(String(page.status))
    const starts = [...(await page.clone().text()).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
    await Promise.all(
      starts.map(async (path) => {
        if (await caches.match(path, { ignoreSearch: true })) return
        const script = await fetch(path)
        // A script that's gone is a 404. A server that answers with the page itself instead sends something that can't run.
        if (!script.ok || script.headers.get('content-type')?.includes('text/html')) throw new Error(path)
        await script.arrayBuffer() // into the browser's cache, for the page
      }),
    )
    return page
  }
  try {
    const slow = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('slow')), 3000))
    return await Promise.race([fromServer(), slow])
  } catch {
    // Saved with a revision in its query.
    return (await caches.match('/index.html', { ignoreSearch: true })) ?? fetch(request)
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    // Installable PWA for phone capture. The service worker only caches the app shell, never /api.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Rawmark',
        short_name: 'Rawmark',
        description: 'Instant offers on raw Pokémon cards',
        theme_color: '#f3f2f0',
        background_color: '#f3f2f0',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // No page is served straight from the save: freshPage decides.
      workbox: {
        navigateFallback: null,
        directoryIndex: null,
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) => request.mode === 'navigate' && !url.pathname.startsWith('/api'),
            handler: freshPage,
          },
        ],
      },
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        // React, the router and Auth0 change rarely: their own chunk caches across deploys of our code.
        advancedChunks: {
          groups: [{ name: 'vendor', test: /node_modules[\\/](react|react-dom|react-router|@auth0|scheduler)/ }],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
  },
  server: {
    // The Spring Boot app serves the API on 8080 in local development; API_PROXY points a second stack elsewhere.
    proxy: {
      '/api': process.env.API_PROXY ?? 'http://localhost:8080',
    },
  },
})
