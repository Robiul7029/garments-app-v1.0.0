#!/usr/bin/env node
/**
 * `npm run dev` entry point (used by BOTH the project root and the
 * `garments-full-app/` sub-folder).
 *
 * Problem this solves:
 *   - Vite is pinned to port 5174 with `strictPort: true`, so a dev server that
 *     is still running from an earlier terminal makes the next `npm run dev`
 *     die with "Port 5174 is already in use" instead of printing the URL.
 *   - `garments-full-app/` has no index.html, so Vite started from there served
 *     a 404 / blank page on its own port.
 *
 * Behaviour:
 *   1. Always serves the project root (the folder that owns index.html).
 *   2. If port 5174 is already served by THIS project, reuses it and just
 *      prints the URL — `npm run dev` never fails with "port in use" again.
 *   3. If something else holds the port, that process is stopped and a fresh
 *      server is started.
 *   4. Vite keeps running in-process, so edits still hot-reload.
 *   5. STABILITY: the server is a WATCHED child process, not this script itself.
 *      A crash (OOM, an unhandled transform error, a killed socket) is reported and
 *      the server is restarted automatically instead of taking the terminal down
 *      with it. If the same port is left half-open after a crash, it is freed first.
 *   6. MEMORY: the child runs with an explicit heap cap (DEV_HEAP_MB, default 2048)
 *      and Vite's file watcher is pointed at source folders only, so long hot-reload
 *      sessions do not grow without bound.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const here = dirname(fileURLToPath(import.meta.url)); // <project>/scripts
const projectRoot = resolve(here, '..');
const PORT = 5174;
const URL_STRING = `http://localhost:${PORT}/`;

const isWindows = process.platform === 'win32';

const fatal = (message) => {
  console.error(`\n\u2716 ${message}\n`);
  process.exit(1);
};

// ---------------------------------------------------------------- root check
// The sub-folder copy has no index.html; the root does. Always serve the root.
if (!existsSync(resolve(projectRoot, 'index.html'))) {
  fatal('No index.html found — this is not the app root (expected garments-full-app-7).');
}

// ------------------------------------------------------------ port helpers
const run = (cmd, args) =>
  new Promise((res) => {
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true });
    } catch {
      return res('');
    }
    let out = '';
    child.stdout?.on('data', (d) => (out += d));
    child.stderr?.on('data', (d) => (out += d));
    child.on('error', () => res(''));
    child.on('close', () => res(out));
  });

/** PIDs listening on PORT (empty when the port is free). */
async function listeningPids() {
  if (isWindows) {
    const out = await run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `(Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue).OwningProcess | Sort-Object -Unique`,
    ]);
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s));
  }
  const out = await run('lsof', ['-ti', `tcp:${PORT}`, '-sTCP:LISTEN']);
  return out.split(/\s+/).filter((s) => /^\d+$/.test(s));
}

/**
 * Is the server on PORT the Vite instance of THIS project?
 * `localhost` resolves to ::1 or 127.0.0.1 first depending on the machine, and Vite
 * binds only one of them. Checking a single host made this return false while the
 * server was in fact running, and `npm run dev` then died with
 * "Port 5174 is already in use" instead of reusing the live server.
 */
async function isOurDevServer() {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    try {
      const res = await fetch(`http://${host}:${PORT}/`, {
        headers: { Accept: 'text/html' },
        signal: AbortSignal.timeout(3000),
      });
      const html = await res.text();
      if (res.ok && html.includes('/src/main.jsx')) return true;
    } catch {
      /* try the next loopback address */
    }
  }
  return false;
}

async function killPid(pid) {
  console.log(`  · stopping old process on port ${PORT} (PID ${pid})`);
  if (isWindows) {
    await run('taskkill', ['/PID', String(pid), '/F', '/T']);
  } else {
    await run('kill', ['-9', String(pid)]);
  }
}

async function freePort() {
  const pids = await listeningPids();
  for (const pid of pids) await killPid(pid);
  if (pids.length) await sleep(1200); // let the socket drain
}

// ------------------------------------------------------------------- main
if (await isOurDevServer()) {
  const pids = await listeningPids();
  console.log(
    `\n\u2714 The app is already running (PID ${pids.join(', ') || 'unknown'}) — reusing it, nothing to start.`,
  );
  console.log(`  \u279c  Local:   ${URL_STRING}`);
  console.log('  (hot reload is active: save a file and this browser page updates)\n');
  process.exit(0);
}

await freePort();

console.log('Starting the app from the project root:');
console.log(`  ${projectRoot}\n`);

process.chdir(projectRoot);

// Resolve the vite CLI through the package entry, not the `bin` field: modern
// vite wraps its bin in a string-prefixed object, which require.resolve cannot
// take directly.
const viteBin = (() => {
  for (const base of [projectRoot, here]) {
    try {
      const require = createRequire(resolve(base, 'package.json'));
      return resolve(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
    } catch {
      /* try next base */
    }
  }
  return null;
})();

if (!viteBin || !existsSync(viteBin)) {
  fatal('vite is not installed here. Run `npm install` in the project root first.');
}

// ---------------------------------------------------------------- supervised run
// The dev server runs as a CHILD process so this launcher can survive it:
//
//   - An out-of-memory kill (exit 134 / SIGKILL) or any other exit is logged in
//     English and the server is started again after a short pause, instead of the
//     terminal session ending with a bare stack trace.
//   - The heap cap keeps a long hot-reload session from eating the machine. Raise
//     it with DEV_HEAP_MB=<megabytes> when the project grows.
//   - Ctrl+C stops the child AND this launcher, so no orphan holds the port.
const HEAP_MB = Number(process.env.DEV_HEAP_MB) || 2048;
const MAX_RESTARTS = Number(process.env.DEV_MAX_RESTARTS) || 20;

let child = null;
let stops = 0;
let shuttingDown = false;

function startServer() {
  child = spawn(
    process.execPath,
    [`--max-old-space-size=${HEAP_MB}`, viteBin, '--port', String(PORT), '--strictPort'],
    { cwd: projectRoot, stdio: 'inherit', env: { ...process.env, FORCE_COLOR: '1' } },
  );

  child.on('error', (err) => {
    console.error(`\n\u2716 Could not start the dev server: ${err.message}\n`);
  });

  child.on('exit', async (code, signal) => {
    if (shuttingDown) return;

    const reason = signal ? `signal ${signal}` : `exit code ${code}`;
    const oom = code === 134 || signal === 'SIGKILL' || String(reason).includes('OutOfMemory');
    console.error('');
    console.error(`\u2716 The dev server stopped (${reason})${oom ? ' — it looks like it ran out of memory.' : '.'}`);

    if (stops >= MAX_RESTARTS) {
      console.error(`\u2716 Giving up after ${MAX_RESTARTS} restarts. Fix the error above, then run \`npm run dev\` again.`);
      process.exit(1);
    }

    stops += 1;
    const waitMs = Math.min(5000, 800 * stops);
    console.error(`  \u21bb Restarting in ${(waitMs / 1000).toFixed(1)}s (attempt ${stops}/${MAX_RESTARTS})…`);
    console.error('  Tip: a repeated crash on one file is a code error — the stack above names it.');
    await sleep(waitMs);

    // A half-closed socket left by the dead process would make the restart fail
    // with "port in use", which is the crash-loop this guard exists to prevent.
    await freePort();
    startServer();
  });
}

function shutdown() {
  shuttingDown = true;
  try {
    child?.kill();
  } catch {
    /* already gone */
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

startServer();
