#!/usr/bin/env node
// 일정 데이터 암호화/복호화 도구
//
//   TRIP_PASSWORD=암호 node tools/crypt.mjs encrypt   private/trip.json + private/routes.json → data/trip.enc
//   TRIP_PASSWORD=암호 node tools/crypt.mjs decrypt   data/trip.enc → private/trip.json + private/routes.json
//
// 형식: gzip(JSON) 을 AES-256-GCM 으로 암호화. 키는 PBKDF2-SHA256(암호, salt, ITER).
// salt 는 기존 trip.enc 의 것을 재사용한다 (그래야 "이 기기 기억하기"로 저장된 키가 업데이트 후에도 유효).
// 암호를 바꿀 때만 --new-salt 를 붙인다.
import { webcrypto as crypto } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ENC = path.join(ROOT, 'data', 'trip.enc');
const TRIP = path.join(ROOT, 'private', 'trip.json');
const ROUTES = path.join(ROOT, 'private', 'routes.json');
const ITER = 600000;

const b64 = buf => Buffer.from(buf).toString('base64');
const unb64 = s => new Uint8Array(Buffer.from(s, 'base64'));

async function deriveKey(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
    base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

async function encrypt(password, newSalt) {
  const trip = JSON.parse(fs.readFileSync(TRIP, 'utf8'));
  const routes = fs.existsSync(ROUTES) ? JSON.parse(fs.readFileSync(ROUTES, 'utf8')) : {};
  let salt;
  if (!newSalt && fs.existsSync(ENC)) {
    const old = JSON.parse(fs.readFileSync(ENC, 'utf8'));
    salt = unb64(old.salt);
    // 같은 암호인지 확인 (다른 암호로 덮어쓰는 실수 방지)
    const k = await deriveKey(password, salt, old.iter);
    try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(old.iv) }, k, unb64(old.ct)); }
    catch { throw new Error('기존 trip.enc 와 암호가 다릅니다. 암호를 바꾸려면 --new-salt 를 붙이세요.'); }
  } else {
    salt = crypto.getRandomValues(new Uint8Array(16));
  }
  const key = await deriveKey(password, salt, ITER);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = gzipSync(Buffer.from(JSON.stringify({ trip, routes })), { level: 9 });
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  const out = { v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct), updated: trip.meta?.updated };
  fs.mkdirSync(path.dirname(ENC), { recursive: true });
  fs.writeFileSync(ENC, JSON.stringify(out));
  console.log(`암호화 완료 → data/trip.enc (${fs.statSync(ENC).size} bytes)`);
}

async function decrypt(password) {
  const enc = JSON.parse(fs.readFileSync(ENC, 'utf8'));
  const key = await deriveKey(password, unb64(enc.salt), enc.iter);
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(enc.iv) }, key, unb64(enc.ct)); }
  catch { throw new Error('암호가 틀렸습니다.'); }
  const { trip, routes } = JSON.parse(gunzipSync(Buffer.from(plain)).toString('utf8'));
  fs.mkdirSync(path.dirname(TRIP), { recursive: true });
  fs.writeFileSync(TRIP, JSON.stringify(trip, null, 2) + '\n');
  fs.writeFileSync(ROUTES, JSON.stringify(routes));
  console.log('복호화 완료 → private/trip.json, private/routes.json');
}

const [cmd, ...flags] = process.argv.slice(2);
const pw = process.env.TRIP_PASSWORD;
if (!pw || !['encrypt', 'decrypt'].includes(cmd)) {
  console.error('사용법: TRIP_PASSWORD=암호 node tools/crypt.mjs encrypt|decrypt [--new-salt]');
  process.exit(1);
}
(cmd === 'encrypt' ? encrypt(pw, flags.includes('--new-salt')) : decrypt(pw))
  .catch(e => { console.error('오류:', e.message); process.exit(1); });
