// 브라우저 쪽 복호화 (tools/crypt.mjs 와 같은 형식)
const KEY_STORE = 'kagawa2026:key';

const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));

export async function loadEnc() {
  const res = await fetch('data/trip.enc', { cache: 'no-cache' });
  if (!res.ok) throw new Error('데이터를 불러오지 못했어요');
  return res.json();
}

async function gunzip(buf) {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

async function decryptWith(key, enc) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(enc.iv) }, key, unb64(enc.ct));
  return JSON.parse(await gunzip(plain));
}

export async function unlockWithPassword(enc, password) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: unb64(enc.salt), iterations: enc.iter },
    base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  const data = await decryptWith(key, enc); // 틀리면 여기서 throw
  return { data, key };
}

export async function rememberKey(key, enc) {
  const raw = await crypto.subtle.exportKey('raw', key);
  localStorage.setItem(KEY_STORE, JSON.stringify({ salt: enc.salt, k: b64(raw) }));
}

export async function unlockWithStoredKey(enc) {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY_STORE) || 'null');
    if (!saved || saved.salt !== enc.salt) return null;
    const key = await crypto.subtle.importKey('raw', unb64(saved.k), 'AES-GCM', false, ['decrypt']);
    return await decryptWith(key, enc);
  } catch {
    localStorage.removeItem(KEY_STORE);
    return null;
  }
}

export function forgetKey() { localStorage.removeItem(KEY_STORE); }
