#!/usr/bin/env node
// Puts a new TestFlight build of the native iPhone app into the app's public beta group and submits it to Apple's beta review, so everyone with
// the public TestFlight link gets each build once Apple has passed it. Run by .github/workflows/ios-native.yml after the
// upload: it waits until App Store Connect has processed the build and made its TestFlight details (up to 40 min), copies "What to Test" from the
// build before (or a default), adds the build to the group and submits it. A group that does not exist yet is skipped
// (the public beta is the maintainers' choice: make the external group with its public link in App Store Connect).
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE (the .p8), ASC_BUNDLE_ID (the app's bundle id), BUILD (the build number),
//      ASC_PUBLIC_GROUP (default Public Beta).
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE, BUILD } = process.env;
const BUNDLE = process.env.ASC_BUNDLE_ID;
const GROUP = process.env.ASC_PUBLIC_GROUP || 'Public Beta';
const WAIT_MIN = Number(process.env.ASC_WAIT_MIN || 40);
const DEFAULT_TEST = 'Sign in with your Linedesk account. Check the inbox, a call, call back, contacts and settings. Tell us what is broken or confusing: support@linedesk.ai';
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_FILE || !BUNDLE || !BUILD) { console.error('ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_FILE, ASC_BUNDLE_ID and BUILD are needed.'); process.exit(1); }

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${b64({ iss: ASC_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
  const sig = sign('sha256', Buffer.from(head), { key: createPrivateKey(readFileSync(ASC_KEY_FILE)), dsaEncoding: 'ieee-p1363' });
  return `${head}.${sig.toString('base64url')}`;
}
async function api(method, path, body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method, headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) { const e = new Error(`${method} ${path}: ${r.status} ${text.slice(0, 300)}`); e.status = r.status; throw e; }
  return text ? JSON.parse(text) : null;
}

const app = (await api('GET', `/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE)}`)).data[0];
if (!app) throw new Error(`No app with bundle id ${BUNDLE} in App Store Connect.`);
const group = (await api('GET', `/v1/apps/${app.id}/betaGroups?limit=200`)).data.find((g) => g.attributes.name === GROUP && !g.attributes.isInternalGroup);
if (!group) { console.log(`No external group "${GROUP}": the build stays with the internal testers.`); process.exit(0); }

// App Store Connect lists an upload only after a few minutes, then processes it.
let build;
for (const until = Date.now() + WAIT_MIN * 60_000; Date.now() < until; await new Promise((r) => setTimeout(r, 30_000))) {
  build = (await api('GET', `/v1/builds?filter[app]=${app.id}&filter[version]=${encodeURIComponent(BUILD)}&limit=1`)).data[0];
  if (build?.attributes.processingState === 'VALID') break;
  if (build && ['FAILED', 'INVALID'].includes(build.attributes.processingState)) throw new Error(`Build ${BUILD} is ${build.attributes.processingState}.`);
}
if (build?.attributes.processingState !== 'VALID') throw new Error(`Build ${BUILD} was not processed within ${WAIT_MIN} min; add it to ${GROUP} by hand.`);

// A processed build only takes part in TestFlight once Apple has made its beta details, a few minutes later: before,
// adding it to a group answers 404.
const deadline = Date.now() + WAIT_MIN * 60_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (;;) {
  const detail = (await api('GET', `/v1/builds/${build.id}/buildBetaDetail`).catch((e) => { if (e.status === 404) return null; throw e; }))?.data;
  if (detail?.attributes.internalBuildState) break;
  if (Date.now() > deadline) throw new Error(`Build ${BUILD} has no TestFlight details after ${WAIT_MIN} min; add it to ${GROUP} by hand.`);
  await sleep(30_000);
}

/** Retries a call that answers 404 while Apple is still setting the build up. */
async function retry(call) {
  for (let i = 1; ; i++) {
    try { return await call(); } catch (e) {
      if (e.status !== 404 || i >= 10) throw e;
      console.log(`Not ready yet (${e.message.slice(0, 80)}), retry ${i} in 30 s.`);
      await sleep(30_000);
    }
  }
}

// What to Test: the build before's text, so testers always see one.
const before = (await api('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5&include=betaBuildLocalizations`));
const prior = (before.included ?? []).find((l) => l.type === 'betaBuildLocalizations' && l.attributes.whatsNew && l.attributes.locale === 'en-US');
const whatsNew = prior?.attributes.whatsNew || DEFAULT_TEST;
const locs = (await api('GET', `/v1/builds/${build.id}/betaBuildLocalizations`)).data;
const mine = locs.find((l) => l.attributes.locale === 'en-US');
if (mine) { if (!mine.attributes.whatsNew) await api('PATCH', `/v1/betaBuildLocalizations/${mine.id}`, { data: { type: 'betaBuildLocalizations', id: mine.id, attributes: { whatsNew } } }); }
else await api('POST', '/v1/betaBuildLocalizations', { data: { type: 'betaBuildLocalizations', attributes: { locale: 'en-US', whatsNew }, relationships: { build: { data: { type: 'builds', id: build.id } } } } });

await retry(() => api('POST', `/v1/betaGroups/${group.id}/relationships/builds`, { data: [{ type: 'builds', id: build.id }] }));
try {
  const s = await api('POST', '/v1/betaAppReviewSubmissions', { data: { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: build.id } } } } });
  console.log(`Build ${BUILD} is in ${GROUP} and submitted to Apple's beta review (${s.data.attributes.betaReviewState}).`);
} catch (e) {
  // Already submitted, or Apple passes builds of an approved version by itself.
  if (e.status !== 409 && e.status !== 422) throw e;
  console.log(`Build ${BUILD} is in ${GROUP}; beta review: ${e.message.slice(0, 200)}`);
}
