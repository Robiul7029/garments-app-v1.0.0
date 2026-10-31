#!/usr/bin/env node
/**
 * Guard for the `garments-full-app/` sub-folder.
 *
 * That folder holds a copy of the sources but NO index.html, so running Vite
 * from there starts a server on a second port that answers every URL with
 * "HTTP ERROR 404" / a blank page. That is what made `npm run dev` look broken
 * while the real app was already running on 5174.
 *
 * `npm run dev` in that folder now stops here and points at the real root.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url)); // <project>/scripts
const projectRoot = resolve(here, '..');
const entry = resolve(projectRoot, 'index.html');

if (!existsSync(entry)) {
  console.error(`\n✖ No index.html found at ${entry} — this is not the app root.\n`);
  process.exit(1);
}

console.log('Starting the app from the project root:');
console.log(`  ${projectRoot}\n`);
process.chdir(projectRoot);

const vite = resolve(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
if (!existsSync(vite)) {
  console.error('✖ vite is not installed here. Run `npm install` in the project root first.\n');
  process.exit(1);
}

await import(pathToFileURL(vite).href);
