import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// The app lives at the project root: index.html -> /src/main.jsx -> App.jsx.
// `root` is stated explicitly so `npm run dev` always serves this folder's
// index.html no matter which directory it is launched from (Vite otherwise
// uses its cwd, which produced HTTP ERROR 404 / a blank page when the dev
// server was started one level up).
const projectRoot = fileURLToPath(new URL('.', import.meta.url));

// A Node core module that a browser bundle must not reach for.
const NODE_CORE = /^(stream|fs|path|os|util|events|crypto|zlib|buffer|http|https|net|tls|url|assert|child_process)(\/.*)?$/;

/**
 * Replaces Node's `stream` (and its friends) with a harmless empty module in the BROWSER build.
 *
 * WHY: `xlsx-js-style` is the styled SheetJS build used by the Excel exports. It is written to
 * run under Node as well as in a browser, so it imports `stream` for its file-writing helpers.
 * A browser has no `stream`, and Vite says so on every page load:
 *
 *   Module "stream" has been externalized for browser compatibility.
 *   Cannot access "stream.Readable" in client code.
 *
 * The app never touches that code path — it builds a workbook in memory and hands it to
 * `XLSX.writeFile`, which uses a Blob download in the browser — so the import is dead weight.
 * Resolving it to an empty module removes the warning AND the failed lookup, and changes no
 * behaviour: nothing in this app ever calls a `Readable`.
 *
 * Applied to the DEPENDENCY optimiser too, because the warning is emitted while Vite
 * pre-bundles `xlsx-js-style` for the dev server.
 */
function ignoreNodeCoreModules() {
  return {
    name: 'ignore-node-core-in-browser',
    enforce: 'pre',
    resolveId(source) {
      if (NODE_CORE.test(String(source || ''))) {
        // `browser: false` marks it as client code, so it is not treated as an external.
        return { id: '\0node-core-shim', moduleSideEffects: false, browser: false };
      }
      return null;
    },
    load(id) {
      if (id === '\0node-core-shim') {
        // An empty ES module: any named import resolves to `undefined` instead of throwing.
        return 'export default {}; export const Readable = undefined; export const Writable = undefined; export const Duplex = undefined; export const Transform = undefined; export const PassThrough = undefined;';
      }
      return null;
    },
  };
}

export default defineConfig({
  root: projectRoot,
  plugins: [ignoreNodeCoreModules(), react()],
  optimizeDeps: {
    // Pre-build `xlsx-js-style` (and the plain `xlsx` used by a few screens) so the dev
    // server resolves `stream` through the shim above instead of externalizing it.
    include: ['xlsx', 'xlsx-js-style'],
  },
  server: {
    // 5174 is the port the app is developed on. 5173 is left free because a
    // leftover instance on it silently pushed the server to 5174, and a second
    // launch then failed with "Port 5174 is already in use".
    port: 5174,
    // Fail loudly instead of hopping to a random port: a different port is how
    // a stale server (or another project) ends up answering on the URL you
    // opened, showing a 404 / blank screen for the app you just changed.
    strictPort: true,
    // React Router uses the History API (BrowserRouter), so an internal route
    // such as /admin or /settings/security is a real request on refresh or on
    // a direct visit. SPA fallback answers those with index.html so App.jsx
    // mounts and the router resolves the route client-side.
    historyApiFallback: true,
    fs: { allow: [projectRoot] },
    watch: {
      // Duplicate copies of the sources live in ./backup_before_flatten (and the
      // former ./garments-full-app); they are not part of the build and only cause noise.
      ignored: ['**/backup_before_flatten/**', '**/garments-full-app/**', '**/qa-app/**', '**/.vite-cache/**'],
    },
  },
  // The production bundle gets the same shim: a Rollup external would leave a bare
  // `import 'stream'` in the output, which is a network 404 at runtime.
  preview: { port: 5174, strictPort: true },
});
