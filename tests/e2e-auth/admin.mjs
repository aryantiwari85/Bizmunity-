
import { PROJECT } from './lib.mjs';
const FS = `http://${process.env.EMU_HOST || '127.0.0.1'}:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const AU = `http://${process.env.EMU_HOST || '127.0.0.1'}:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT}`;
const H = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const dec = (v) => {
  if (!v) return v;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return +v.integerValue;
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
  return v;
};
const enc = (x) => typeof x === 'string' ? { stringValue: x } : typeof x === 'boolean' ? { booleanValue: x } : Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
export async function getDocA(path) {
  const r = await fetch(`${FS}/${path}`, { headers: H });
  if (r.status === 404) return null;
  const j = await r.json();
  return Object.fromEntries(Object.entries(j.fields || {}).map(([k, v]) => [k, dec(v)]));
}
export async function setDocA(path, data) {
  const fields = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)]));
  const r = await fetch(`${FS}/${path}`, { method: 'PATCH', headers: H, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('setDocA ' + r.status + (await r.text()));
}
export async function lookup(uid) {
  const r = await fetch(`${AU}/accounts:lookup`, { method: 'POST', headers: H, body: JSON.stringify({ localId: [uid] }) });
  const j = await r.json();
  const u = (j.users || [])[0];
  return u ? { email: u.email, providers: (u.providerUserInfo || []).map((p) => p.providerId) } : null;
}
export async function signUpPassword(email, password) {
  const r = await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  return (await r.json()).localId;
}
export async function signUpGoogle(email, name) {
  const idToken = JSON.stringify({ sub: 'g-' + email.replace(/\W/g, ''), email, email_verified: true, name });
  const r = await fetch(`http://${process.env.EMU_HOST || '127.0.0.1'}:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=fake`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postBody: `id_token=${encodeURIComponent(idToken)}&providerId=google.com`, requestUri: 'http://localhost', returnSecureToken: true, returnIdpCredential: true }),
  });
  const j = await r.json();
  return j.localId;
}
