// Leaflet 지도: 마커, 날짜별 경로, 스크롤 연동 카메라
/* global L */
const DAY_COLOR = { d1: '#22345c', d2: '#c8283a' };
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createMap(el, data, routes, { onMarkerClick, pinLabel }) {
  const mobile = matchMedia('(max-width: 900px)').matches;
  const map = L.map(el, {
    zoomControl: false, scrollWheelZoom: false, dragging: !L.Browser.mobile, tap: false,
    zoomSnap: 0.25, attributionControl: true,
  });
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  // 단순화한 벡터 지도 (OpenFreeMap positron 기반, tools/map_style.py 로 생성)
  L.maplibreGL({
    style: new URL('assets/map-style.json', location.href).href,
    attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  }).addTo(map);
  map.attributionControl.setPrefix(false);

  const pad = mobile ? [36, 36] : [50, 50];
  // 왼쪽 위 버튼 + 핀 이름표(핀 위 약 70px)가 가리지 않도록 위쪽 여백을, 아래 출처·접기 버튼 몫으로 아래 여백을 더 둔다
  const padOpts = { paddingTopLeft: [pad[0], pad[1] + (mobile ? 64 : 48)], paddingBottomRight: [pad[0], pad[1] + (mobile ? 22 : 10)] };
  const places = data.places;
  const markers = {};      // place → marker
  const firstRef = {};     // place → {day, idx} 처음 등장

  // ---- 마커 ----
  data.days.forEach(day => day.stops.forEach((s, idx) => {
    if (markers[s.place]) return;
    const p = places[s.place];
    const { label, kind } = pinLabel(day, s, idx);
    const icon = L.divIcon({
      className: 'pin-wrap', iconSize: [34, 34], iconAnchor: [17, 41], tooltipAnchor: [0, -40],
      html: `<div class="pin k-${kind}${s.place === 'takatsuki' ? ' home' : ''}"><span>${label}</span></div>`,
    });
    const m = L.marker([p.lat, p.lng], { icon, riseOnHover: true, keyboard: true, title: p.ja }).addTo(map);
    m.bindTooltip(p.ja, { direction: 'top', className: 'tt' });
    m.on('click', () => onMarkerClick(firstRef[s.place]));
    markers[s.place] = m;
    firstRef[s.place] = { day: day.id, idx };
  }));

  // ---- 경로 (흐린 바탕 + 진행분) ----
  const legs = [];         // {day, idx, leg, base, prog}
  const allBounds = L.latLngBounds([]);
  const dayBounds = {};
  data.days.forEach((day, di) => {
    dayBounds[day.id] = L.latLngBounds([]);
    (routes[day.id] || []).forEach((leg, idx) => {
      if (!leg) return;
      const walk = leg.mode === 'walk';
      const base = L.polyline(leg.coords, {
        color: DAY_COLOR[day.id], weight: 4, opacity: .22, dashArray: walk ? '2 8' : null, lineCap: 'round', interactive: false,
      }).addTo(map);
      legs.push({ di, day: day.id, idx, leg, base, prog: null });
      allBounds.extend(base.getBounds());
      dayBounds[day.id].extend(base.getBounds());
    });
  });
  data.days.forEach(day => day.stops.forEach(s => { const p = places[s.place]; dayBounds[day.id].extend([p.lat, p.lng]); }));

  let pending = [];
  function finishDraw() {
    pending.forEach(el => { el.classList.remove('route-draw'); el.style.strokeDasharray = ''; el.style.strokeDashoffset = ''; });
    pending = [];
  }
  map.on('zoomstart', finishDraw);

  let waiting = [];
  function draw(layers) {
    layers.forEach(l => {
      if (!map.hasLayer(l)) return;
      l.setStyle({ opacity: .9 });
      const el = l.getElement?.();
      if (reduce || !el || l.options.dashArray) return;
      const len = el.getTotalLength();
      el.style.strokeDasharray = `${len} ${len}`;
      el.style.strokeDashoffset = len;
      el.getBoundingClientRect();
      el.classList.add('route-draw');
      el.style.strokeDashoffset = '0';
      pending.push(el);
      el.addEventListener('transitionend', () => { el.classList.remove('route-draw'); el.style.strokeDasharray = ''; }, { once: true });
    });
  }

  let active = null;
  let flyTimer = null, drawFallback = null;
  const flush = () => { const w = waiting; waiting = []; draw(w); };
  map.on('moveend', flush);

  function setActive(dayId, idx) {
    const di = data.days.findIndex(d => d.id === dayId);
    const key = `${dayId}:${idx}`;
    if (active === key) return;
    active = key;
    const stop = data.days[di].stops[idx];

    // 마커 강조
    Object.entries(markers).forEach(([place, m]) => {
      const pin = m.getElement()?.querySelector('.pin');
      const on = place === stop.place;
      pin?.classList.toggle('is-active', on);
      m.setZIndexOffset(on ? 1000 : 0);
      if (on) m.openTooltip(); else m.closeTooltip();
    });

    // 진행 경로 켜고 끄기
    legs.forEach(l => {
      const on = l.di < di || (l.di === di && l.idx <= idx);
      if (on && !l.prog) {
        l.prog = L.polyline(l.leg.coords, {
          color: DAY_COLOR[l.day], weight: 5, opacity: 0, lineCap: 'round', lineJoin: 'round',
          dashArray: l.leg.mode === 'walk' ? '2 9' : null, interactive: false,
        }).addTo(map);
        waiting.push(l.prog);
      } else if (!on && l.prog) {
        l.prog.remove(); l.prog = null;
      }
    });

    // 카메라
    clearTimeout(flyTimer);
    flyTimer = setTimeout(() => {
      const leg = routes[dayId]?.[idx];
      const p = places[stop.place];
      const opts = { duration: reduce ? 0 : 1.1, animate: !reduce };
      if (di === 0 && idx === 0) map.flyToBounds(allBounds, { ...opts, ...padOpts });
      else if (leg && leg.dist > 2500) map.flyToBounds(L.latLngBounds(leg.coords), { ...opts, ...padOpts, maxZoom: 14 });
      else if (leg) map.flyToBounds(L.latLngBounds(leg.coords).pad(0.6), { ...opts, ...padOpts, maxZoom: 16 });
      else map.flyTo([p.lat, p.lng], stop.kind === 'move' ? 12 : 15, opts);
      clearTimeout(drawFallback);
      drawFallback = setTimeout(flush, 1800);
    }, 90);
  }

  function fit(which) {
    const b = which === 'all' ? allBounds : dayBounds[which];
    map.flyToBounds(b, { ...padOpts, duration: reduce ? 0 : 1 });
  }

  map.fitBounds(allBounds, { padding: pad });
  return {
    map, setActive, fit,
    invalidate: () => { map.invalidateSize(); if (!active) map.fitBounds(allBounds, { padding: pad }); },
  };
}
