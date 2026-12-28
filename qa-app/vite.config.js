import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/**
 * QA-only config for the sync check: the PROJECT is the root, so Vite serves ../src as the
 * app sources and node_modules from the project. Only three edges are swapped:
 * `firebase/*` for an in-memory mock, and the auth / activity contexts for stubs.
 * Everything else — DataContext, appDataStore, the seed, the migration, the writes — is the
 * real code. `npm run dev` and `npm run build` never use this file.
 */
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here('..'),
  cacheDir: here('.vite-cache'),
  plugins: [react()],
  resolve: {
    alias: [
      // Vite's own browser client. This MUST come first: the broader rules below would
      // otherwise rewrite this path and the page stalls before it ever renders.
      { find: /^\/node_modules\/vite\/dist\/client\/env\.mjs$/, replacement: here('../node_modules/vite/dist/client/env.mjs') },
      { find: /^firebase\/firestore$/, replacement: here('fb-mock.mjs') },
      { find: /^firebase\/auth$/, replacement: here('fb-mock.mjs') },
      { find: /^firebase\/app$/, replacement: here('fb-mock.mjs') },
      { find: /^firebase$/, replacement: here('fb-mock.mjs') },
      { find: './AuthContext', replacement: here('AuthContext.stub.jsx') },
      { find: './ActivityContext', replacement: here('ActivityContext.stub.jsx') },
    ],
  },
  server: { port: 5196, fs: { allow: [here('..')] } },
});

