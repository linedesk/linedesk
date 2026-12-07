#!/usr/bin/env node
// Uploads the signed release bundle to Google Play and rolls it out on a testing track (default: open testing, the
// track Play calls "beta"), with its R8 mapping file when there is one. Run by .github/workflows/android-native.yml on
// main after the bundle is built. Play reviews the release like one made by hand; testers get it once it passes.
// Env: PLAY_SERVICE_ACCOUNT_JSON_B64 (the service account's JSON key, base64; it needs "Release to testing tracks" for the app in
//      Play Console › Users and permissions), BUNDLE (the .aab), VERSION_NAME, VERSION_CODE,
//      optional MAPPING (mapping.txt), PLAY_PACKAGE (default ai.linedesk.app), PLAY_TRACK (default beta),
//      RELEASE_NOTES (en-US text).
import { createSign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const env = process.env;
const PACKAGE = env.PLAY_PACKAGE || 'ai.linedesk.app';
const TRACK = env.PLAY_TRACK || 'beta';
const { BUNDLE, VERSION_NAME, VERSION_CODE, MAPPING } = env;
if (!env.PLAY_SERVICE_ACCOUNT_JSON_B64 || !BUNDLE || !VERSION_NAME || !VERSION_CODE) {
  console.error('PLAY_SERVICE_ACCOUNT_JSON_B64, BUNDLE, VERSION_NAME and VERSION_CODE are needed.');
  process.exit(1);
}
let key;
try {
  key = JSON.parse(Buffer.from(env.PLAY_SERVICE_ACCOUNT_JSON_B64, 'base64').toString('utf8'));
} catch {
  // Never print the parse error: it can quote part of the key.
  console.error('PLAY_SERVICE_ACCOUNT_JSON_B64 is not a base64-encoded JSON key.');
  process.exit(1);
}
if (!key.client_email || !key.private_key) {
  console.error('PLAY_SERVICE_ACCOUNT_JSON_B64 has no client_email or private_key.');
  process.exit(1);
}
const notes = env.RELEASE_NOTES || `Linedesk ${VERSION_NAME} (${VERSION_CODE}), the newest build from main.`;

async function token() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: key.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`;
  const sig = createSign('RSA-SHA256').update(head).sign(key.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${sig}` }),
  });
  if (!r.ok) throw new Error(`Google sign-in for ${key.client_email}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).access_token;
}

const auth = `Bearer ${await token()}`;
const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const upload = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;
async function api(method, url, body, type = 'application/json') {
  const r = await fetch(url, {
    method, headers: { authorization: auth, ...(body ? { 'content-type': type } : {}) },
    body: body && type === 'application/json' ? JSON.stringify(body) : body,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${url.replace(/^https:\/\/[^/]+/, '')}: ${r.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

const edit = (await api('POST', `${base}/edits`, {})).id;
try {
  const bundle = await api('POST', `${upload}/edits/${edit}/bundles?uploadType=media`, readFileSync(BUNDLE), 'application/octet-stream');
  if (String(bundle.versionCode) !== String(VERSION_CODE)) throw new Error(`Play read version code ${bundle.versionCode}, expected ${VERSION_CODE}.`);
  if (MAPPING && existsSync(MAPPING)) {
    await api('POST', `${upload}/edits/${edit}/apks/${VERSION_CODE}/deobfuscationFiles/proguard?uploadType=media`,
      readFileSync(MAPPING), 'application/octet-stream');
  }
  await api('PUT', `${base}/edits/${edit}/tracks/${TRACK}`, {
    track: TRACK,
    releases: [{ name: `${VERSION_NAME} (${VERSION_CODE})`, versionCodes: [String(VERSION_CODE)], status: 'completed',
      releaseNotes: [{ language: 'en-US', text: notes.slice(0, 500) }] }],
  });
  await api('POST', `${base}/edits/${edit}:commit`);
  console.log(`${VERSION_NAME} (${VERSION_CODE}) is on the ${TRACK} track of ${PACKAGE}; it reaches testers once Google has reviewed it.`);
} catch (e) {
  await api('DELETE', `${base}/edits/${edit}`).catch(() => {});
  throw e;
}
