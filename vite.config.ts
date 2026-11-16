import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { DEFAULT_SUPABASE_ANON_KEY, DEFAULT_SUPABASE_URL } from './src/config/supabaseDefaults';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Vite only hands variables prefixed with VITE_ to the browser bundle, and a
  // host such as Cloudflare Pages may inject the Supabase values under their
  // plain names. Accept every spelling, then fall back to the committed public
  // defaults so no build can end up without a connection.
  const env = loadEnv(mode, process.cwd(), '');
  const supabaseUrl = env.VITE_SUPABASE_URL || env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const supabaseAnonKey =
    env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;

  return {
    plugins: [react()],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(supabaseAnonKey),
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      /*
       * Rollup's default splitting puts every module reachable from the entry
       * into one file. That made the entry chunk 804 kB, because the router
       * pulled in every page it could statically see. The route-level
       * `React.lazy` calls in App.tsx already break that graph, so the entry is
       * now small; the groups below only keep the third-party libraries
       * together.
       *
       * Libraries are grouped by how often they change, not by size. React and
       * the router ship together because they are always needed at once and a
       * browser fetches them in parallel anyway. Leaflet is isolated so the map
       * screen never re-downloads it when unrelated app code changes.
       *
       * Supabase is deliberately NOT listed. It is only reachable through the
       * lazy AuthContext, so Rollup already emits it as its own on-demand chunk
       * (about 120 kB) that the landing page never requests. Naming it here
       * backfired: Rollup placed Vite's shared `__vitePreload` helper inside
       * the chunk, the entry then imported that helper, and the landing page
       * ended up preloading the whole Supabase client through the chunk graph.
       * Leaving it unnamed keeps the helper with the entry, where it belongs.
       */
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('react-router')) return 'vendor-router';
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) {
              return 'vendor-react';
            }
            if (id.includes('leaflet')) return 'vendor-leaflet';
          },
        },
      },
      // The map screen is the largest lazy chunk and is only reached on
      // navigation, so the default warning threshold is not useful here.
      chunkSizeWarningLimit: 700,
    },
    optimizeDeps: {
      // Pre-bundle lucide-react in dev. Excluding it made the dev server serve
      // one module per icon, which slowed cold start substantially.
      include: ['lucide-react'],
    },
  };
});
