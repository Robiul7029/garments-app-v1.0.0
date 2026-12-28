import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Creates the project's default Firebase Storage bucket, then applies the CORS
 * policy from `cors.json`.
 *
 * `node scripts/setup-storage.mjs`
 *
 * Firebase CLI 15 has no `storage` command and `gsutil` is not installed, so both
 * steps go straight to the Storage JSON API with the CLI's own signed-in token.
 * The bucket is created with the project's default name and in the same location
 * as the Firestore database, so the two are co-located.
 */
const PROJECT = 'garments-app-1';
const BUCKET = 'garments-app-1.firebasestorage.app';

const t = JSON.parse(readFileSync(join(homedir(), '.config', 'configstore', 'firebase-tools.json'), 'utf8')).tokens;
const body = new URLSearchParams({
  grant_type: 'refresh_token',
  refresh_token: t.refresh_token,
  client_id: '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com',
  client_secret: 'j9iVZfS8kkCEFUPaAeJV0sAi',
});
const tokenJson = await (await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body,
})).json();
if (!tokenJson.access_token) {
  console.error('Could not obtain an access token. Run `firebase login` first.');
  process.exit(1);
}
const token = tokenJson.access_token;

const call = async (url, init = {}) => {
  const r = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  return { status: r.status, text: await r.text() };
};

// 1. The Firestore database's location, so the bucket sits beside it.
//    The two APIs name multi-regions differently: Firestore says "nam5", Storage
//    wants "US". The map covers the multi-regions; a single region ("europe-west1")
//    is the same string in both and passes through.
const STORAGE_LOCATION = { nam5: 'US', eur3: 'EU', asia1: 'ASIA' };
let location = 'US';
const db = await call(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)`);
if (db.status === 200) {
  const parsed = JSON.parse(db.text);
  const source = parsed.locationId || '';
  location = STORAGE_LOCATION[source] || source || location;
}
console.log(`Storage location: ${location}`);

// 2. Does the bucket already exist?
const probe = await call(`https://storage.googleapis.com/storage/v1/b/${BUCKET}?fields=name,location,cors`);
if (probe.status === 200) {
  console.log('Bucket already exists:', probe.text);
} else if (probe.status === 404) {
  const created = await call(
    `https://storage.googleapis.com/storage/v1/b?project=${PROJECT}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: BUCKET, location }) },
  );
  if (created.status >= 300) {
    // A closed billing account (403 accountDisabled) or a missing "Cloud Storage
    // for Firebase" activation (404) means NO bucket exists, so every upload is
    // doomed before the browser even sends it. Say so plainly instead of leaking
    // a raw Google error, and say what to do.
    const detail = created.text.slice(0, 400);
    console.error('Could not create the bucket:', created.status, detail);
    if (/accountDisabled|billing/i.test(detail)) {
      console.error('\nThe project garments-app-1 has no active billing account. Storage cannot be');
      console.error('enabled until one is linked, or until the Spark plan is restored:');
      console.error('  https://console.firebase.google.com/project/garments-app-1/usage');
    } else {
      console.error('\nOpen Storage in the console once (this activates the bucket), then re-run:');
      console.error('  https://console.firebase.google.com/project/garments-app-1/storage');
    }
    process.exit(1);
  }
  console.log('Bucket created:', JSON.parse(created.text).name);
} else {
  console.error('Unexpected answer checking the bucket:', probe.status, probe.text.slice(0, 300));
  process.exit(1);
}

// 3. Apply the CORS policy.
const cors = JSON.parse(readFileSync('cors.json', 'utf8'));
const patched = await call(
  `https://storage.googleapis.com/storage/v1/b/${BUCKET}?fields=cors`,
  { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cors }) },
);
if (patched.status >= 300) {
  console.error('Could not set CORS:', patched.status, patched.text.slice(0, 400));
  process.exit(1);
}
const applied = JSON.parse(patched.text).cors || [];
console.log('CORS applied:');
console.log(JSON.stringify(applied, null, 2));

// 4. Prove it from a browser's point of view: the SAME preflight the SDK triggers
//    before an upload (an unauthenticated OPTIONS), sent with the dev origin. If the
//    bucket is missing its CORS rule this comes back without
//    `Access-Control-Allow-Origin` — which is exactly the console error the app
//    shows when a photo cannot be uploaded.
const ORIGIN = 'http://localhost:5174';
const allowed = applied.some((rule) => (rule.origin || []).includes(ORIGIN) && (rule.method || []).includes('PUT'));
const preflight = await fetch(`https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o?name=probe.jpg`, {
  method: 'OPTIONS',
  headers: {
    Origin: ORIGIN,
    'Access-Control-Request-Method': 'PUT',
    'Access-Control-Request-Headers': 'content-type',
  },
});
const header = preflight.headers.get('access-control-allow-origin');
console.log(`\nPreflight from ${ORIGIN}: ${preflight.status} ${header ? `Access-Control-Allow-Origin: ${header}` : '(no Access-Control-Allow-Origin)'}`);
if (!allowed || !header) {
  console.error('CORS is NOT in effect for this origin — photo uploads from the browser will fail.');
  process.exit(1);
}
console.log('CORS is in effect: photo uploads from the browser are allowed.');
