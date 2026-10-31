import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

/**
 * QA-only Vite config: same app, but `utils/attendance` and `context/RoleContext`
 * are aliased to no-backend stubs, so the Smart Attendance form can be loaded in
 * a headless browser without Firestore or an auth session.
 *
 * `root: '..'` makes the ACTIVE app tree (../src, ../index.html) the source, so
 * QA renders the same files the app ships. Dependencies resolve from THIS
 * folder, because that is the only tree with node_modules installed.
 *
 * Not used by the app or the test suite — `npm run dev` / `npm run build` use
 * the normal `vite.config.js`.
 */
export default defineConfig({
  root: '..',
  plugins: [react()],
  resolve: {
    modules: [fileURLToPath(new URL('./node_modules', import.meta.url)), 'node_modules'],
    alias: [
      { find: /^(.*)\/utils\/attendance$/, replacement: fileURLToPath(new URL('./qa-stubs/attendance.js', import.meta.url)) },
      { find: /^(.*)\/context\/RoleContext$/, replacement: fileURLToPath(new URL('./qa-stubs/RoleContext.jsx', import.meta.url)) },

    ],
  },
  server: { port: 5199 },
});
