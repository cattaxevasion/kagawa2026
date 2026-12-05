import { loadEnc, unlockWithPassword, unlockWithStoredKey, rememberKey, forgetKey } from './crypto.js';
import { printTicket, bindSubmit, boardAnimation } from './gate.js';
import { renderSite, heroEntrance } from './site.js';

const $ = id => document.getElementById(id);
let ctl = null;

function mount(payload) {
  ctl = renderSite(payload.trip, payload.routes || {});
  $('lockBtn').addEventListener('click', () => { forgetKey(); location.reload(); });
}

function open() {
  const site = $('site');
  window.scrollTo(0, 0);
  document.body.classList.remove('is-locked');
  site.removeAttribute('aria-hidden');
  site.classList.add('is-open');
  ctl?.invalidate();
  heroEntrance();
}

async function boot() {
  const gate = $('gate');
  gate.classList.add('is-waiting');
  let enc;
  try { enc = await loadEnc(); }
  catch (e) {
    await printTicket();
    $('tMsg').textContent = '데이터를 불러오지 못했어요. 새로고침 해주세요.';
    return;
  }

  const params = new URLSearchParams(location.search);
  if (!params.has('lock')) {
    const saved = await unlockWithStoredKey(enc);
    if (saved) {
      gate.classList.add('is-gone');
      mount(saved);
      open();
      return;
    }
  }

  await printTicket();
  if (!crypto.subtle) {
    $('tMsg').textContent = '보안 연결(https)에서만 열 수 있어요.';
    return;
  }
  bindSubmit(async (pw, remember) => {
    let res;
    try { res = await unlockWithPassword(enc, pw.trim()); }
    catch { return false; }
    if (remember) await rememberKey(res.key, enc);
    mount(res.data);
    await boardAnimation(open);
    return true;
  });
}

boot();
