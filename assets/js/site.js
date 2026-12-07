// 본문 렌더링: 히어로, 타임라인, 물때, 체크리스트, 팁, 변경 이력
import { createMap } from './map.js';

const $ = id => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WD_KO = { sun: '일', mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토' };
const KIND = {
  udon: { icon: '🍜', label: '우동' }, food: { icon: '🍗', label: '骨付鳥' }, sight: { icon: '🏯', label: '관광' },
  exp: { icon: '🙌', label: '체험' }, stay: { icon: '🏨', label: '숙소' }, onsen: { icon: '♨️', label: '온천' }, move: { icon: '🚗', label: '이동' },
};
const PLACE_ICON = { chichibu: '🌊', yashima: '🌅', takatsuki: '🏠' };
const TAG = {
  cash: '💴 현금만', reserve: '📞 예약 권장', parking: '🅿️ 주차장', noparking: '🚫 주차장 없음', tight: '⏱️ 빠듯',
  drink: '🍺 술', wait: '⏳ 대기 예상', sunset: '🌅 일몰',
};

const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fmtClock = t => { const m = toMin(t); return m >= 1440 ? `${String(Math.floor(m / 60) - 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}(익일)` : t; };
const fmtDur = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;
const weekday = date => WD[new Date(`${date}T12:00:00+09:00`).getUTCDay()];
const gmaps = (q, walk) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}&travelmode=${walk ? 'walking' : 'driving'}`;
const gplace = q => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const groute = (pts, walk) => {
  const [o, ...rest] = pts, d = rest.pop(), w = rest;
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(o)}&destination=${encodeURIComponent(d)}`
    + (w.length ? `&waypoints=${w.map(encodeURIComponent).join('%7C')}` : '') + `&travelmode=${walk ? 'walking' : 'driving'}`;
};

// 하루 동선을 차/도보 구간으로 나누고, 모바일 웹 한도(경유지 3개)에 맞춰 잘라서 구글 지도 경로 링크로 만든다
function dayRouteLinks(day, places) {
  const chains = [];
  let prev = day.startPlace || null, cur = null;
  day.stops.forEach(s => {
    if (!prev || s.place === prev) { prev = s.place; return; }
    const walk = !!s.walk;
    if (!cur || cur.walk !== walk) { cur = { walk, pts: [prev] }; chains.push(cur); }
    cur.pts.push(s.place);
    if (s.kind === 'stay') cur = null;  // 숙소에 들르면 구간을 끊는다
    prev = s.place;
  });
  const links = [];
  chains.forEach(c => {
    for (let i = 0; i < c.pts.length - 1; i += 4) {
      const seg = c.pts.slice(i, i + 5);
      const name = id => places[id].ko.split(' · ')[0];
      const from = name(seg[0]), to = name(seg[seg.length - 1]);
      const loop = from === to && seg.length === 3;
      links.push({ walk: c.walk, from, to: loop ? `${name(seg[1])} → ${to}` : to, n: loop ? 0 : seg.length - 2,
        href: groute(seg.map(id => places[id].navq || places[id].ja), c.walk) });
    }
  });
  return links;
}
const amaps = (q, walk) => `https://maps.apple.com/?daddr=${encodeURIComponent(q)}&dirflg=${walk ? 'w' : 'd'}`;

// 일본 시간 기준 "지금" (테스트: ?now=2026-12-19T12:55)
function nowJST() {
  const q = new URLSearchParams(location.search).get('now');
  const d = q ? new Date(`${q}:00+09:00`) : new Date();
  const j = new Date(d.getTime() + 9 * 3600e3);
  return { date: j.toISOString().slice(0, 10), min: j.getUTCHours() * 60 + j.getUTCMinutes(), ts: d.getTime() };
}

// ---------- 영업시간 자동 검사 ----------
export function checkHours(stop, date) {
  if (!stop.hours) return null;
  const wd = weekday(date);
  if (stop.closed?.includes(wd)) return { level: 'bad', text: `이 날(${WD_KO[wd]})은 정기휴무예요! 일정 확인 필요` };
  const h = stop.hours.find(h => !h.days || h.days.includes(wd));
  if (!h) return { level: 'warn', text: `${WD_KO[wd]}요일 영업시간 정보가 없어요` };
  const arr = toMin(stop.time), leave = stop.until ? toMin(stop.until) : arr + 30;
  const open = toMin(h.open), close = toMin(h.close);
  if (arr >= close) return { level: 'bad', text: `마감(${fmtClock(h.close)}) 후 도착이에요!` };
  if (arr < open) return { level: 'warn', text: `개점(${h.open}) ${open - arr}분 전 도착 → 대기` };
  if (leave > close) return { level: 'warn', text: `머무는 중에 마감(${fmtClock(h.close)})돼요` };
  const left = close - arr;
  if (left <= 60) return { level: 'warn', text: `도착 시 마감까지 ${left}분 — 서두르기!` };
  return { level: 'ok', text: `영업 중 도착 · 마감까지 ${fmtDur(left)}` };
}

function hoursText(stop) {
  if (!stop.hours) return '';
  return stop.hours.map(h => `${h.open}–${fmtClock(h.close)}${h.days ? ` (${h.days.map(d => WD_KO[d]).join('·')})` : ''}`).join(', ');
}

// ---------- 히어로 ----------
// 그릇 일러스트: 평면 아이콘 스타일의 가케우동 (굵은 면 + 맑은 국물 + 파·가마보코·새우튀김)
function bowlSVG() {
  // 면 한 가닥 = 외곽선·광택 없는 굵은 선. 겹친 가닥이 구분되도록 색만 살짝 번갈아 쓴다
  let nIdx = 0;
  const noodle = (d, tones = ['#fbf2da', '#f1e2bb', '#f7ebcb']) => `<path d="${d}" stroke="${tones[nIdx++ % 3]}" stroke-width="9"/>`;
  const lifted = ['#fffdf7', '#fbf3df', '#fff9ec'];  // 들어 올린 면은 배경보다 밝게
  const negi = (x, y, r = 4.4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#7db446"/><circle cx="${x}" cy="${y}" r="${r * .45}" fill="#e6f3c8"/>`;
  return `
  <svg viewBox="0 0 300 270" aria-hidden="true">
    <defs><clipPath id="brothClip"><ellipse cx="150" cy="152" rx="113" ry="20.5"/></clipPath></defs>
    <g class="steam" transform="translate(0 4)">
      <path d="M115 112 q-12 -16 0 -32 q12 -16 0 -32"/>
      <path d="M150 104 q-12 -16 0 -32 q12 -16 0 -32"/>
      <path d="M185 112 q-12 -16 0 -32 q12 -16 0 -32"/>
    </g>
    <ellipse cx="150" cy="252" rx="92" ry="10" fill="rgba(60,40,10,.12)"/>
    <path d="M24 146 Q30 238 150 242 Q270 238 276 146 Z" fill="#22345c"/>
    <g fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="3">
      <path d="M44 190 a18 18 0 0 1 36 0 a18 18 0 0 1 36 0 a18 18 0 0 1 36 0 a18 18 0 0 1 36 0 a18 18 0 0 1 36 0 a18 18 0 0 1 36 0"/>
      <path d="M62 214 a18 18 0 0 1 36 0 a18 18 0 0 1 36 0 a18 18 0 0 1 36 0 a18 18 0 0 1 36 0 a18 18 0 0 1 36 0"/>
    </g>
    <rect x="112" y="238" width="76" height="12" rx="4" fill="#1a2846"/>
    <!-- 입구: 테두리 → 안쪽 벽 → 국물 -->
    <ellipse cx="150" cy="146" rx="126" ry="29" fill="#34508a"/>
    <ellipse cx="150" cy="146" rx="124" ry="27.5" fill="none" stroke="#5878b4" stroke-width="2.5"/>
    <ellipse cx="150" cy="148" rx="119" ry="25" fill="#15213b"/>
    <ellipse cx="150" cy="152" rx="113" ry="20.5" fill="#c98d3e"/>
    <g clip-path="url(#brothClip)">
      <ellipse cx="150" cy="158" rx="104" ry="16" fill="#d9a352"/>
      <ellipse cx="148" cy="154" rx="24" ry="5" fill="#a8732c" opacity=".5"/>
      <g fill="none" stroke-linecap="round">
        ${noodle('M50 146 q22 -8 44 0 t44 0')}
        ${noodle('M40 156 q24 -9 48 -1 t48 1 t46 -3 t40 2')}
        ${noodle('M166 142 q20 -7 40 0 t40 2')}
        ${noodle('M60 166 q24 6 48 1 t50 -1 t46 -4 t40 0')}
        ${noodle('M150 152 q18 -6 34 0 t34 1')}
        ${noodle('M96 172 q30 4 60 0 t54 -3')}
      </g>
      <path d="M62 138 q88 -12 176 0" fill="none" stroke="#f0c77d" stroke-width="2" stroke-linecap="round" opacity=".7"/>
    </g>
    <!-- 나루토 (소용돌이 어묵) -->
    <g transform="translate(82 152) rotate(-8)">
      <ellipse rx="17" ry="11" fill="#fffaf1" stroke="#ecd6bf" stroke-width="1.5"/>
      <path d="M0 0 c1.5 -1.5 4 -.5 3.6 1.6 c-.5 2.8 -5.6 3.4 -7.6 .6 c-2.4 -3.4 .8 -7.4 5 -7 c5 .5 7.6 5.4 5.4 9.4 c-2.2 4 -9 5 -12.6 1.4" fill="none" stroke="#e8738e" stroke-width="2.6" stroke-linecap="round"/>
    </g>
    <!-- 텐카스 -->
    <g fill="#e9bb5c" stroke="#c98a35" stroke-width="1">
      <circle cx="122" cy="166" r="2.4"/><circle cx="131" cy="170" r="1.8"/><circle cx="182" cy="167" r="2.2"/><circle cx="173" cy="171" r="1.6"/><circle cx="110" cy="142" r="1.8"/><circle cx="196" cy="140" r="2"/>
    </g>
    <!-- 송송 썬 파 -->
    <g>${[[110, 156], [120, 150], [104, 164], [130, 160], [116, 168], [176, 156], [188, 162], [168, 163], [196, 154], [182, 148]].map(([x, y], i) => negi(x, y, i % 3 ? 4.2 : 4.8)).join('')}</g>
    <!-- 새우튀김 -->
    <g transform="translate(222 152) rotate(-14)">
      <path d="M30 -1 l14 -15 l4 6 l-2 9 l2 9 l-4 6 z" fill="#d1452e"/>
      <path d="M31 -1 h13 M31 -1 l11 -8 M31 -1 l11 8" stroke="#a5301f" stroke-width="1.4" stroke-linecap="round"/>
      <g fill="#dc9a3c">
        <ellipse cx="0" cy="0" rx="34" ry="10"/>
        ${[-26, -16, -6, 4, 14, 24].map(x => `<circle cx="${x}" cy="-8" r="4.6"/><circle cx="${x + 5}" cy="8" r="4.2"/>`).join('')}
        <circle cx="-33" cy="0" r="6"/>
      </g>
      <ellipse cx="-2" cy="-3" rx="26" ry="4" fill="#efbf61"/>
      <g fill="#b97425"><circle cx="-18" cy="3" r="1.6"/><circle cx="-4" cy="5" r="1.3"/><circle cx="10" cy="2" r="1.6"/><circle cx="20" cy="5" r="1.2"/></g>
    </g>
    <!-- 젓가락으로 든 면 -->
    <g class="noodle-lift">
      <g fill="none" stroke-linecap="round" style="filter: drop-shadow(2px 3px 2.5px rgba(122,82,24,.28))">
        ${noodle('M138 152 C128 128 146 110 140 90 C136 76 140 64 146 58 C152 52 160 56 162 68', lifted)}
        ${noodle('M152 154 C146 130 160 112 154 92 C150 78 152 66 156 60 C162 54 170 58 170 72', lifted)}
        ${noodle('M166 151 C160 128 172 110 166 90 C162 76 164 66 168 58', lifted)}
      </g>
      <path d="M118 64 L272 18" stroke="#8a5a32" stroke-width="7" stroke-linecap="round"/>
      <path d="M124 76 L278 36" stroke="#a06a3c" stroke-width="7" stroke-linecap="round"/>
    </g>
  </svg>`;
}

function renderHero(data, routes) {
  const m = data.meta;
  const udon = data.days.flatMap(d => d.stops).filter(s => s.udon).length;
  const km = Math.round(Object.values(routes).flat().filter(l => l && l.mode === 'drive').reduce((a, l) => a + l.dist, 0) / 1000);
  const n = nowJST();
  const dayN = Math.round((new Date(`${m.start}T00:00:00Z`) - new Date(`${n.date}T00:00:00Z`)) / 864e5);
  const endN = Math.round((new Date(`${m.end}T00:00:00Z`) - new Date(`${n.date}T00:00:00Z`)) / 864e5);
  const dday = dayN > 0 ? [`D-${dayN}`, '출발까지'] : endN >= 0 ? [`DAY ${1 - dayN}`, '여행 중! 🍜'] : ['FIN', '다녀왔어요 🍜'];
  $('hero').innerHTML = `
    <div class="hero-text">
      <h1 aria-label="${esc(m.title)}">${[...m.title].map(c => c === ' ' ? ' ' : `<span class="w">${esc(c)}</span>`).join('')}</h1>
      <div class="brush" lang="ja">${esc(m.titleJa)}</div>
      <div class="hero-when">
        <div class="dday"><b>${dday[0]}</b><span>${dday[1]}</span></div>
        <p class="dates"><time datetime="${m.start}">12.19 토</time> – <time datetime="${m.end}">12.20 일</time><span>1박 2일 · 자동차</span></p>
      </div>
      <div class="stats">
        <div class="stat"><i>🍜</i><b data-count="${udon}">0</b><span>우동집</span></div>
        <div class="stat"><i>🍗</i><b data-count="1">0</b><span>一鶴</span></div>
        <div class="stat"><i>🚗</i><b data-count="${km}">0</b><span>km 드라이브</span></div>
        <div class="stat"><i>👥</i><b data-count="${m.people}">0</b><span>명</span></div>
      </div>
    </div>
    <div class="hero-bowl">
      <svg class="hero-ring" viewBox="0 0 300 300" aria-hidden="true"><defs><path id="ringPath" d="M150 150 m-138 0 a138 138 0 1 1 276 0 a138 138 0 1 1 -276 0"/></defs>
        <text><textPath href="#ringPath">SANUKI UDON · KAGAWA 2026 · 讃岐うどん巡り · UDON AIR UD008 · TKT ✈ TAK · </textPath></text></svg>
      ${bowlSVG()}
    </div>
    <a class="scrollcue" href="#plan">일정 보기</a>`;
  $('bowlTotal').textContent = udon;
}

function countUp(el) {
  const to = +el.dataset.count;
  if (reduce) { el.textContent = to; return; }
  const t0 = performance.now(), dur = 1200;
  const step = now => {
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(to * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function heroEntrance() {
  if (reduce) { document.querySelectorAll('[data-count]').forEach(countUp); return; }
  const letters = document.querySelectorAll('.hero h1 .w');
  letters.forEach((w, i) => w.animate([
    { opacity: 0, transform: 'translateY(40px) rotate(8deg)' }, { opacity: 1, transform: 'none' }
  ], { duration: 650, delay: 120 + i * 55, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' }));
  ['.hero .brush', '.hero .hero-when', '.hero .stats', '.hero .scrollcue'].forEach((sel, i) =>
    document.querySelector(sel)?.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }],
      { duration: 600, delay: 80 + i * 110, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' }));
  document.querySelector('.hero-bowl')?.animate([
    { opacity: 0, transform: 'translateY(60px) scale(.8) rotate(-6deg)' }, { opacity: 1, transform: 'none' }
  ], { duration: 900, delay: 250, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
  setTimeout(() => document.querySelectorAll('[data-count]').forEach(countUp), 500);
  const seal = $('brandSeal');
  seal.animate([{ transform: 'scale(0) rotate(-40deg)' }, { transform: 'scale(1.25) rotate(-2deg)', offset: .6 }, { transform: 'scale(1) rotate(-6deg)' }],
    { duration: 700, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}

// ---------- 물때 그래프 ----------
function tideSVG(t) {
  const X0 = 6 * 60, X1 = 21 * 60, W = 600, H = 210, top = 46, bot = 166;
  const low = toMin(t.low), high = toMin(t.high), prevHigh = low - (high - low);
  const ext = [[prevHigh, 1], [low, 0], [high, 1], [high + (high - low), 0]];
  const lvl = m => {
    for (let i = 0; i < ext.length - 1; i++) {
      const [a, ha] = ext[i], [b, hb] = ext[i + 1];
      if (m >= a && m <= b) return ha + (hb - ha) * (1 - Math.cos(Math.PI * (m - a) / (b - a))) / 2;
    }
    return 1;
  };
  const x = m => (m - X0) / (X1 - X0) * W, y = v => bot - v * (bot - top);
  let d = '';
  for (let m = X0; m <= X1; m += 5) d += `${m === X0 ? 'M' : 'L'}${x(m).toFixed(1)} ${y(lvl(m)).toFixed(1)} `;
  const area = `${d} L${W} ${H - 10} L0 ${H - 10} Z`;
  const [v0, v1] = t.visit.map(toMin);
  const ticks = [6, 9, 12, 15, 18, 21].map(h => `<text x="${x(h * 60)}" y="${H + 16}" text-anchor="middle" font-size="19" fill="#8a8f9c">${h}시</text>`).join('');
  const sun = toMin(t.sunset);
  return `
  <svg viewBox="0 -4 ${W} ${H + 26}" role="img" aria-label="12월 20일 물때: 간조 ${t.low}, 만조 ${t.high}, 일몰 ${t.sunset}">
    <defs><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5fa8c9" stop-opacity=".55"/><stop offset="1" stop-color="#5fa8c9" stop-opacity=".05"/></linearGradient></defs>
    <rect x="${x(v0)}" y="4" width="${x(v1) - x(v0)}" height="${H - 14}" rx="8" fill="#c8283a" fill-opacity=".1"/>
    <text x="${(x(v0) + x(v1)) / 2}" y="26" text-anchor="middle" font-size="19" font-weight="700" fill="#c8283a">방문 ${t.visit[0]}~${t.visit[1]}</text>
    <path d="${area}" fill="url(#sea)"/>
    <path class="tide-line" d="${d}" fill="none" stroke="#2f6f8f" stroke-width="4" stroke-linecap="round"/>
    <line x1="${x(sun)}" x2="${x(sun)}" y1="34" y2="${H - 10}" stroke="#e0634a" stroke-dasharray="4 4"/>
    <text x="${x(sun) + 6}" y="${bot + 28}" font-size="19" fill="#e0634a">🌅 일몰 ${t.sunset}</text>
    <circle cx="${x(low)}" cy="${y(0)}" r="8" fill="#2f6f8f"/><text x="${x(low)}" y="${y(0) + 30}" text-anchor="middle" font-size="19" font-weight="700" fill="#2f6f8f">간조 ${t.low}</text>
    <circle cx="${x(high)}" cy="${y(1)}" r="8" fill="#2f6f8f"/><text x="${x(high)}" y="${y(1) - 14}" text-anchor="middle" font-size="19" font-weight="700" fill="#2f6f8f">만조 ${t.high}</text>
    <line x1="0" x2="${W}" y1="${H - 10}" y2="${H - 10}" stroke="#d6dde2"/>
    ${ticks}
  </svg>`;
}

// ---------- 타임라인 ----------
function renderTimeline(data, routes) {
  const P = data.places;
  let udonN = 0, html = '';
  const order = [];
  data.days.forEach(day => {
    const legs = routes[day.id] || [];
    const km = Math.round(legs.filter(l => l && l.mode === 'drive').reduce((a, l) => a + l.dist, 0) / 1000);
    const u = day.stops.filter(s => s.udon).length;
    html += `<header class="day-head reveal" data-day="${day.id}" id="${day.id}">
      <h2>${esc(day.title)}</h2>
      <div class="meta"><span class="when">${day.id.slice(1)}일차 · ${esc(day.dateLabel)}</span><span>🍜 우동 ${u}곳</span><span>🚗 약 ${km}km</span><span>📍 ${day.stops.filter(s => s.kind !== 'move').length}곳</span></div>
      <div class="day-links"><span class="dl-title">구글 지도로 경로 보기</span>${dayRouteLinks(day, P).map((l, i) =>
        `<a href="${l.href}" target="_blank" rel="noopener">${l.walk ? '🚶' : '🚗'} ${esc(l.from)} → ${esc(l.to)}${l.n ? ` <small>경유 ${l.n}</small>` : ''}</a>`).join('')}</div>
    </header>`;
    day.stops.forEach((s, idx) => {
      const p = P[s.place];
      const leg = legs[idx];
      const k = KIND[s.kind] || KIND.move;
      if (leg) {
        const walk = leg.mode === 'walk';
        const dist = leg.dist >= 1000 ? `${(leg.dist / 1000).toFixed(1)}km` : `${leg.dist}m`;
        const dur = walk ? Math.max(1, Math.round(leg.dist / 75)) : Math.round(leg.dur / 60);
        html += `<div class="leg"><div class="rail"></div><span>${walk ? '🚶' : '🚗'} <b>${dist}</b> · 약 ${fmtDur(dur)}</span></div>`;
      }
      if (s.udon) udonN++;
      order.push({ day: day.id, idx, udon: s.udon ? udonN : 0 });
      const icon = PLACE_ICON[s.place] || k.icon;
      const id = `stop-${day.id}-${idx}`;
      if (s.kind === 'move') {
        html += `<article class="stop is-move k-move reveal" id="${id}" data-day="${day.id}" data-idx="${idx}">
          <div class="rail"><span class="dot">${s.end ? '🏁' : icon}</span></div>
          <div class="card"><div class="card-top"><time>${s.time}</time><span class="kind">${s.end ? '도착' : '이동'}</span></div>
            <h3>${esc(s.title)}</h3>${s.sub ? `<p class="ko">${esc(s.sub)}</p>` : ''}</div>
        </article>`;
        return;
      }
      const chk = checkHours(s, day.date);
      const kindLabel = s.udon ? `우동 #${udonN}` : s.bonus ? `${k.label} · 🍜 보너스` : k.label;
      const closedTxt = [s.closed?.length ? `${s.closed.map(d => WD_KO[d]).join('·')} 휴무` : '', s.closedNote || ''].filter(Boolean).join(' · ');
      html += `<article class="stop k-${s.kind} reveal" id="${id}" data-day="${day.id}" data-idx="${idx}">
        <div class="rail"><span class="dot">${icon}</span></div>
        <div class="card">
          <div class="card-top"><time>${s.time}${s.until ? `<small>~${s.until}</small>` : ''}</time><span class="kind${s.udon ? ' n' : ''}">${kindLabel}</span></div>
          ${s.kind === 'stay' ? `<h3>${esc(s.title)}</h3><p class="ko"><span lang="ja">${esc(p.ja)}</span> · ${esc(p.ko.replace(/^숙소 · /, ''))}` : `<h3 lang="ja">${esc(p.ja)}</h3>
          <p class="ko">${esc(p.ko)}`}${p.approx ? ' <span class="approx">· 지도 위치는 대략적</span>' : ''}</p>
          ${s.must ? `<p class="must" lang="ja">${esc(s.must)}</p>` : ''}
          ${s.notes?.length ? `<ul class="notes">${s.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
          ${s.tags?.length ? `<div class="badges">${s.tags.map(t => `<span class="badge ${t}">${TAG[t] || esc(t)}</span>`).join('')}</div>` : ''}
          <dl class="info">
            ${s.hours ? `<dt>영업</dt><dd>${hoursText(s)}</dd>` : ''}
            ${closedTxt ? `<dt>휴무</dt><dd>${esc(closedTxt)}</dd>` : ''}
            ${s.price ? `<dt>요금</dt><dd>${esc(s.price)}</dd>` : ''}
            ${p.addr ? `<dt>주소</dt><dd lang="ja">${esc(p.addr)}</dd>` : ''}
            ${p.tel ? `<dt>전화</dt><dd><a href="tel:${p.tel.replace(/-/g, '')}">${esc(p.tel)}</a></dd>` : ''}
          </dl>
          ${chk ? `<div class="check ${chk.level}">${chk.level === 'ok' ? '✅' : chk.level === 'warn' ? '⚠️' : '⛔'} ${esc(chk.text)}</div>` : ''}
          ${s.tide && data.tide ? `<div class="tide"><h4>🌊 ${esc(data.tide.date.slice(5).replace('-', '/'))} 물때 (${esc(data.tide.ref)})</h4>${tideSVG(data.tide)}<p class="cap">간조·만조·일몰 시각은 실제 값, 곡선은 그 사이를 이은 추정치예요.</p></div>` : ''}
          <div class="actions">
            <a class="btn primary" href="${gmaps(p.navq || p.ja, s.walk)}" target="_blank" rel="noopener"><svg class="ic" aria-hidden="true"><use href="#i-nav"/></svg>길찾기</a>
            <a class="btn" href="${gplace(p.navq || p.ja)}" target="_blank" rel="noopener"><svg class="ic" aria-hidden="true"><use href="#i-map"/></svg>구글 지도</a>
            <a class="btn" href="${amaps(p.navq || p.ja, s.walk)}" target="_blank" rel="noopener"><svg class="ic" aria-hidden="true"><use href="#i-map"/></svg>Apple 지도</a>
            <button class="btn" data-show="${day.id}:${idx}"><svg class="ic" aria-hidden="true"><use href="#i-pin"/></svg>지도에서 보기</button>
          </div>
        </div>
      </article>`;
    });
  });
  $('timeline').innerHTML = html;
  return order;
}

// ---------- 준비 / 팁 / 변경 이력 ----------
const CHECK_KEY = 'kagawa2026:check';
function renderPrep(data) {
  const done = new Set(JSON.parse(localStorage.getItem(CHECK_KEY) || '[]'));
  $('prep').innerHTML = `
    <div class="sec-head reveal"><h2>출발 전 체크리스트</h2><span class="jp">準備</span></div>
    <div class="progress reveal"><i id="prepBar"></i></div>
    <ul class="checklist">${data.checklist.map(c => `
      <li class="reveal"><label>
        <input type="checkbox" data-id="${esc(c.id)}" ${done.has(c.id) ? 'checked' : ''}>
        <span class="box"></span>
        <span class="txt">${esc(c.text)}${c.sub ? `<small>${esc(c.sub)}</small>` : ''}</span>
        <span class="hanko" aria-hidden="true">済</span>
      </label></li>`).join('')}</ul>
    <p style="font-size:.75rem;color:var(--ink-3);margin-top:10px">체크 표시는 이 기기에만 저장돼요.</p>`;
  const update = () => {
    const boxes = [...$('prep').querySelectorAll('input[type=checkbox]')];
    const on = boxes.filter(b => b.checked);
    $('prepBar').style.width = `${on.length / boxes.length * 100}%`;
    localStorage.setItem(CHECK_KEY, JSON.stringify(on.map(b => b.dataset.id)));
  };
  $('prep').addEventListener('change', e => { if (e.target.matches('input')) { update(); if (e.target.checked) navigator.vibrate?.(15); } });
  setTimeout(update, 300);
}

function renderTips(data) {
  $('tips').innerHTML = `
    <div class="sec-head reveal"><h2>팁 & 주의사항</h2><span class="jp">心得</span></div>
    <ul class="tiplist">${data.tips.map(t => `<li class="tip reveal"><i aria-hidden="true">${t.icon}</i><div><h3>${esc(t.title)}</h3><p>${esc(t.text)}</p></div></li>`).join('')}</ul>
    <div class="planb reveal"><h3>🅱️ 플랜 B · 원래 후보였던 곳</h3><ul>${data.planB.map(b => `
      <li><p><b lang="ja">${esc(b.title)}</b>${esc(b.text)}</p>${b.navq ? `<a class="btn icon" href="${gmaps(b.navq)}" target="_blank" rel="noopener" aria-label="${esc(b.title)} 길찾기"><svg class="ic" aria-hidden="true"><use href="#i-nav"/></svg></a>` : ''}</li>`).join('')}</ul></div>
    <p class="reveal" style="font-size:.85rem;color:var(--ink-2);margin-top:20px">🙅 제외: ${data.meta.excluded.map(esc).join(' · ')}</p>`;
}

function renderChanges(data) {
  $('changes').innerHTML = `
    <div class="sec-head reveal"><h2>변경 이력</h2><span class="jp">更新</span></div>
    <ul class="changelog">${[...data.changelog].reverse().map(c => `<li class="reveal"><time>${esc(c.date)}</time>${esc(c.text)}</li>`).join('')}</ul>`;
  $('foot').innerHTML = `
    <p>마지막 업데이트 ${esc(data.meta.updated)} · 영업시간·휴무는 바뀔 수 있으니 출발 전에 다시 확인하세요</p>
    <p>지도 © OpenFreeMap · OpenMapTiles · OpenStreetMap contributors · 경로 OSRM</p>
    <button id="lockBtn">🔒 이 기기에서 잠그기</button>`;
}

// ---------- 지금 / 다음 ----------
function renderNowNext(data) {
  const bar = $('nownext');
  const tick = () => {
    const n = nowJST();
    const day = data.days.find(d => d.date === n.date);
    if (!day) { bar.hidden = true; return; }
    const st = day.stops;
    let cur = -1;
    st.forEach((s, i) => { if (toMin(s.time) <= n.min) cur = i; });
    const next = st[cur + 1];
    const name = s => esc(s.title || data.places[s.place].ja);
    let html = `<span class="live">LIVE</span>`;
    if (cur >= 0) html += `<span>지금 <b>${name(st[cur])}</b>${st[cur].until ? ` (~${st[cur].until})` : ''}</span>`;
    if (next) html += `<span>· 다음 <b>${name(next)}</b> ${next.time} (${fmtDur(toMin(next.time) - n.min)} 후) <a href="#stop-${day.id}-${cur + 1}">보기 →</a></span>`;
    else html += `<span>· 오늘 일정 끝! 수고했어요 🙌</span>`;
    bar.innerHTML = html;
    bar.hidden = false;
  };
  tick();
  setInterval(tick, 30000);
}

// ---------- 조립 ----------
function readProgress() {
  const bar = document.createElement('i');
  bar.className = 'readbar';
  $('topbar').appendChild(bar);
  let ticking = false;
  const update = () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${h > 0 ? Math.min(1, scrollY / h) : 0})`;
    ticking = false;
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  update();
}

export function renderSite(data, routes) {
  readProgress();
  renderHero(data, routes);
  const order = renderTimeline(data, routes);
  renderPrep(data);
  renderTips(data);
  renderChanges(data);
  renderNowNext(data);

  // 등장 애니메이션
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }),
    { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.reveal').forEach(el => io.observe(el));
  // 물때 선 그리기
  const tl = document.querySelector('.tide-line');
  if (tl && !reduce) {
    const L = tl.getTotalLength();
    tl.style.strokeDasharray = L; tl.style.strokeDashoffset = L;
    const tio = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { tl.style.transition = 'stroke-dashoffset 2s ease'; tl.style.strokeDashoffset = 0; tio.disconnect(); }
    }), { threshold: .6 });
    tio.observe(tl);
  }

  // 지도
  let udonSeq = 0;
  const pinNo = {};
  const ctl = createMap($('map'), data, routes, {
    pinLabel: (day, s) => {
      if (s.place === 'takatsuki') return { label: '🏠', kind: 'move' };
      if (s.kind === 'stay') return { label: '宿', kind: 'stay' };
      if (s.kind === 'move') return { label: '•', kind: 'move' };
      pinNo[day.id] = (pinNo[day.id] || 0) + 1;
      return { label: s.udon ? `${++udonSeq}` : (PLACE_ICON[s.place] || KIND[s.kind].icon), kind: s.kind };
    },
    onMarkerClick: ref => {
      const el = $(`stop-${ref.day}-${ref.idx}`);
      el?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      activate(ref.day, ref.idx);
    },
  });
  document.querySelectorAll('.map-tools button').forEach(b => b.addEventListener('click', () => ctl.fit(b.dataset.fit)));
  const mapWrap = document.querySelector('.plan-map');
  $('mapToggle').addEventListener('click', () => {
    const c = mapWrap.classList.toggle('is-collapsed');
    $('mapToggle').textContent = c ? '지도 펼치기 ▼' : '지도 접기 ▲';
    $('mapToggle').setAttribute('aria-expanded', String(!c));
    setTimeout(() => ctl.invalidate(), 380);
  });

  // 스크롤 ↔ 지도 연동 + 우동 카운터
  let shown = 0;
  function activate(dayId, idx) {
    document.querySelectorAll('.stop.is-active').forEach(e => e.classList.remove('is-active'));
    $(`stop-${dayId}-${idx}`)?.classList.add('is-active');
    ctl.setActive(dayId, idx);
    const pos = order.findIndex(o => o.day === dayId && o.idx === idx);
    const eaten = order.slice(0, pos + 1).reduce((a, o) => Math.max(a, o.udon), 0);
    if (eaten !== shown) {
      const b = $('bowlCount');
      b.textContent = eaten;
      if (eaten > shown) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
      shown = eaten;
    }
  }
  $('timeline').addEventListener('click', e => {
    const b = e.target.closest('[data-show]');
    if (!b) return;
    const [d, i] = b.dataset.show.split(':');
    if (mapWrap.classList.contains('is-collapsed')) $('mapToggle').click();
    activate(d, +i);
  });
  const mobile = matchMedia('(max-width: 900px)').matches;
  const band = mobile ? '-58% 0px -36% 0px' : '-45% 0px -50% 0px';
  const sio = new IntersectionObserver(es => {
    const hit = es.filter(e => e.isIntersecting).pop();
    if (hit) activate(hit.target.dataset.day, +hit.target.dataset.idx);
  }, { rootMargin: band });
  document.querySelectorAll('.stop').forEach(el => sio.observe(el));

  return ctl;
}
