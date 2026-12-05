// A small Firestore client for the Track Rush server, using the REST API and a Google service account.
// The key is the JSON file from Firebase console -> Project settings -> Service accounts -> Generate new
// private key, stored in the Vercel environment variable FIREBASE_SERVICE_ACCOUNT (the JSON text, or the
// same text in base64). Requests made with it are trusted by Firestore, so the database rules can refuse
// every write that comes straight from a browser.
import { createSign } from 'node:crypto';

let account, accessToken = null, tokenExpires = 0, testBackend = null;

function readAccount() {
  if (account !== undefined) return account;
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  account = null;
  if (!raw) return account;
  for (const text of [raw, () => Buffer.from(raw, 'base64').toString('utf8')]) {
    try {
      const parsed = JSON.parse(typeof text === 'function' ? text() : text);
      if (parsed.client_email && parsed.private_key && parsed.project_id) { account = parsed; break; }
    } catch { /* try the next form */ }
  }
  return account;
}
export const configured = () => !!testBackend || !!readAccount();
export const projectId = () => readAccount()?.project_id || 'track-rush-64835';
// Tests replace the network with an in-memory database.
export function useTestBackend(backend) { testBackend = backend; }

const b64url = data => Buffer.from(data).toString('base64url');
async function token() {
  if (accessToken && Date.now() < tokenExpires - 60000) return accessToken;
  const a = readAccount();
  if (!a) throw Object.assign(new Error('The server key is not set up.'), { status: 503, code: 'not-configured' });
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: a.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(head + '.' + claims);
  const jwt = head + '.' + claims + '.' + signer.sign(a.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + jwt,
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) throw Object.assign(new Error('Google refused the server key.'), { status: 503, code: 'key-refused' });
  accessToken = body.access_token; tokenExpires = Date.now() + (body.expires_in || 3600) * 1000;
  return accessToken;
}

const base = () => 'https://firestore.googleapis.com/v1/projects/' + projectId() + '/databases/(default)/documents';
const docName = path => 'projects/' + projectId() + '/databases/(default)/documents/' + path;
async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}

// ---------------------------------------------------------------- values
export function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: v.length ? { values: v.map(encode) } : {} };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)])) } };
}
export function decode(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  return null;
}
const decodeFields = fields => Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, decode(x)]));
// One field path for an update mask: names with other characters than letters, digits and _ go in backticks.
export const fieldPath = (...parts) => parts.map(p => /^[A-Za-z_][A-Za-z_0-9]*$/.test(p) ? p : '`' + p.replace(/[`\\]/g, c => '\\' + c) + '`').join('.');

// ---------------------------------------------------------------- reads and writes
export async function getDoc(path) {
  if (testBackend) return testBackend.get(path);
  const { status, data } = await call('GET', base() + '/' + path);
  if (status === 404) return { exists: false, data: null, updateTime: null };
  if (status !== 200) throw Object.assign(new Error('Database read failed'), { status: 502, code: 'database' });
  return { exists: true, data: decodeFields(data.fields || {}), updateTime: data.updateTime };
}
// writes: [{ path, data, mask?: [fieldPath...], exists?: bool, updateTime?: string }] or { path, delete: true }
// All of them happen together or not at all. A failed condition throws with code 'conflict'.
export async function commit(writes) {
  if (testBackend) return testBackend.commit(writes);
  const body = { writes: writes.map(w => {
    if (w.delete) return { delete: docName(w.path) };
    const out = { update: { name: docName(w.path), fields: Object.fromEntries(Object.entries(w.data).map(([k, x]) => [k, encode(x)])) } };
    if (w.mask) out.updateMask = { fieldPaths: w.mask };
    if (w.updateTime) out.currentDocument = { updateTime: w.updateTime };
    else if (w.exists !== undefined) out.currentDocument = { exists: w.exists };
    return out;
  }) };
  const { status, data } = await call('POST', base() + ':commit', body);
  if (status === 200) return data;
  const message = data?.error?.status || '';
  if (status === 409 || status === 412 || message === 'FAILED_PRECONDITION' || message === 'ALREADY_EXISTS' || message === 'ABORTED')
    throw Object.assign(new Error('The record changed meanwhile'), { status: 409, code: 'conflict' });
  throw Object.assign(new Error('Database write failed'), { status: 502, code: 'database' });
}
// Document IDs in a collection (for deleting a player's own ghosts).
export async function listIds(collection, pageSize = 300) {
  if (testBackend) return testBackend.list(collection);
  const ids = [];
  let pageToken = '';
  for (let page = 0; page < 20; page++) {
    const { status, data } = await call('GET', base() + '/' + collection + '?pageSize=' + pageSize + '&mask.fieldPaths=__name__' +
      (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
    if (status !== 200) throw Object.assign(new Error('Database read failed'), { status: 502, code: 'database' });
    for (const d of data.documents || []) ids.push(d.name.split('/').pop());
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return ids;
}
// The first `limit` documents of a top-level collection, ordered by one field (`parts` is its path, for
// example ['t', 'v1', 's']). Documents without the field are left out. `min`/`max` keep only values in
// that range; `select` lists the fields to return. Firestore keeps an index for every field by itself,
// so this needs no setup. Returns [{ id, data }].
export async function topByField(collection, parts, { descending = false, limit = 100, min, max, select } = {}) {
  if (testBackend) return testBackend.top(collection, parts, { descending, limit, min, max });
  const field = { fieldPath: fieldPath(...parts) }, filters = [];
  if (min !== undefined) filters.push({ fieldFilter: { field, op: 'GREATER_THAN_OR_EQUAL', value: encode(min) } });
  if (max !== undefined) filters.push({ fieldFilter: { field, op: 'LESS_THAN_OR_EQUAL', value: encode(max) } });
  const query = { from: [{ collectionId: collection }], orderBy: [{ field, direction: descending ? 'DESCENDING' : 'ASCENDING' }], limit };
  if (filters.length === 1) query.where = filters[0];
  else if (filters.length > 1) query.where = { compositeFilter: { op: 'AND', filters } };
  if (select) query.select = { fields: select.map(p => ({ fieldPath: fieldPath(...p) })) };
  const { status, data } = await call('POST', base() + ':runQuery', { structuredQuery: query });
  if (status !== 200) throw Object.assign(new Error('Database read failed'), { status: 502, code: 'database' });
  return (Array.isArray(data) ? data : []).filter(r => r.document)
    .map(r => ({ id: r.document.name.split('/').pop(), data: decodeFields(r.document.fields || {}) }));
}
// How many documents of a top-level collection have this field equal to a value. Counting costs one
// read per 1000 matching documents.
export async function countWhere(collection, parts, value) {
  if (testBackend) return testBackend.count(collection, parts, value);
  const { status, data } = await call('POST', base() + ':runAggregationQuery', { structuredAggregationQuery: {
    structuredQuery: { from: [{ collectionId: collection }],
      where: { fieldFilter: { field: { fieldPath: fieldPath(...parts) }, op: 'EQUAL', value: encode(value) } } },
    aggregations: [{ alias: 'n', count: {} }] } });
  if (status !== 200) throw Object.assign(new Error('Database read failed'), { status: 502, code: 'database' });
  const n = (Array.isArray(data) ? data : []).find(r => r.result)?.result?.aggregateFields?.n;
  return n ? Number(n.integerValue ?? 0) : 0;
}
// IDs of documents in a top-level collection whose string field equals a value.
export async function findIds(collection, field, value) {
  if (testBackend) return testBackend.find(collection, field, value);
  const { status, data } = await call('POST', base() + ':runQuery', { structuredQuery: {
    from: [{ collectionId: collection }], where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: encode(value) } },
    select: { fields: [{ fieldPath: '__name__' }] }, limit: 500 } });
  if (status !== 200) throw Object.assign(new Error('Database read failed'), { status: 502, code: 'database' });
  return (Array.isArray(data) ? data : []).filter(r => r.document).map(r => r.document.name.split('/').pop());
}
