#!/usr/bin/env node
// Uploads the signed release bundle to Google Play and rolls it out on a testing track (default: open testing, the
// track Play calls "beta"), with its R8 mapping file when there is one. Run by .github/workflows/android-native.yml on
// main after the bundle is built. Play reviews the release like one made by hand; testers get it once it passes.
// Env: PLAY_ACCESS_TOKEN (an OAuth access token with the androidpublisher scope for a service account that may
//      "Release to testing tracks" for the app; in CI from google-github-actions/auth, keyless), BUNDLE (the .aab),
//      VERSION_NAME, VERSION_CODE, optional MAPPING (mapping.txt), PLAY_PACKAGE (default ai.linedesk.app),
//      PLAY_TRACK (default beta), RELEASE_NOTES (en-US text).
import { existsSync, readFileSync } from 'node:fs';

const env = process.env;
const PACKAGE = env.PLAY_PACKAGE || 'ai.linedesk.app';
const TRACK = env.PLAY_TRACK || 'beta';
const { BUNDLE, VERSION_NAME, VERSION_CODE, MAPPING } = env;
if (!env.PLAY_ACCESS_TOKEN || !BUNDLE || !VERSION_NAME || !VERSION_CODE) {
  console.error('PLAY_ACCESS_TOKEN, BUNDLE, VERSION_NAME and VERSION_CODE are needed.');
  process.exit(1);
}
const notes = env.RELEASE_NOTES || `Linedesk ${VERSION_NAME} (${VERSION_CODE}), the newest build from main.`;

const auth = `Bearer ${env.PLAY_ACCESS_TOKEN}`;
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
