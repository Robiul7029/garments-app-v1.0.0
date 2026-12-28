/**
 * Reads the REAL state of the Firebase Storage bucket from the network, without
 * needing gcloud/gsutil and without touching the project's data.
 *
 *   npm run storage:check
 *
 * Two questions, both answered by the server:
 *
 *   1. Does the bucket exist? A bucket that was never created (or whose Firebase
 *      Storage was never activated) answers the download endpoint with a plain 404
 *      — and then no CORS rule can help, because there is nothing to attach it to.
 *   2. Does the bucket allow THIS origin? A CORS preflight (OPTIONS) is the exact
 *      request the browser makes before an upload PUT. If
 *      `Access-Control-Allow-Origin` comes back, uploads will work; if it does not,
 *      the browser blocks the PUT and the console shows
 *      "blocked by CORS policy ... has no HTTP ok status".
 */
const BUCKET = 'garments-app-1.firebasestorage.app';
const ORIGINS = ['http://localhost:5174', 'https://garments-app-1.web.app'];

const objectUrl = (name) => `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(name)}?alt=media`;

async function main() {
  // 1. Bucket existence: ask for an object that cannot exist. A live bucket
  //    answers 404 with a JSON `notFound` body; an uncreated bucket answers with
  //    the generic "Not Found" page of the endpoint.
  const probe = await fetch(objectUrl('_healthcheck/none.jpg'));
  const body = await probe.text();
  const json = (() => { try { return JSON.parse(body); } catch { return null; } })();
  const bucketLive = Boolean(json && json.error);
  console.log(`Bucket ${BUCKET}: HTTP ${probe.status} — ${bucketLive ? 'bucket EXISTS' : 'bucket MISSING / not activated'}`);
  if (!bucketLive) console.log(`  body: ${body.slice(0, 120).replace(/\s+/g, ' ')}`);

  // 2. CORS: one preflight per origin, the request shape the SDK's upload uses.
  for (const origin of ORIGINS) {
    const r = await fetch(`https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o?name=${encodeURIComponent('_healthcheck/probe.jpg')}`, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'PUT',
        'Access-Control-Request-Headers': 'content-type,x-firebase-storage-version',
      },
    });
    const allow = r.headers.get('access-control-allow-origin');
    console.log(`Preflight ${origin}: HTTP ${r.status} — ${allow ? `CORS OK (${allow})` : 'CORS BLOCKED (no Access-Control-Allow-Origin)'}`);
  }
}

main().catch((error) => {
  console.error('Probe failed:', error?.message || error);
  process.exit(1);
});
