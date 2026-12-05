// 비행기 탑승권 입장 화면: 발권 → 코드 입력 → 도장 쾅 → 절취 → 이륙
const $ = id => document.getElementById(id);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = ms => new Promise(r => setTimeout(r, ms));
const anim = (el, kf, opt) => el.animate(kf, { fill: 'forwards', ...opt }).finished;

function barcode() {
  const svg = $('barcode');
  let x = 0, seed = 8;
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  let html = '';
  while (x < 196) {
    const w = 0.6 + Math.floor(rnd() * 3) * 0.7;
    if (rnd() > 0.35) html += `<rect x="${x.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="40" fill="#1d2a44"/>`;
    x += w + 0.6 + rnd() * 0.8;
  }
  svg.setAttribute('viewBox', '0 0 200 40');
  svg.innerHTML = html;
}

function flaps() {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  document.querySelectorAll('.flap').forEach((el, n) => {
    const code = el.dataset.code;
    el.innerHTML = [...code].map(() => '<i>A</i>').join('');
    const cells = [...el.children];
    cells.forEach((c, i) => {
      let t = 0;
      const stopAt = 14 + i * 5 + n * 6;
      const tick = setInterval(() => {
        c.textContent = A[Math.floor(Math.random() * 26)];
        if (++t >= stopAt) { clearInterval(tick); c.textContent = code[i]; if (i === cells.length - 1) setTimeout(() => el.classList.add('is-done'), 250); }
      }, 55);
    });
  });
}

export async function printTicket() {
  const gate = $('gate');
  gate.classList.remove('is-waiting');
  barcode();
  const ticket = $('ticket');
  if (reduce) {
    $('slot').style.display = 'none';
    document.querySelectorAll('.flap').forEach(f => f.classList.add('is-done'));
    await anim(ticket, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
  } else {
    // 프린터 슬롯에서 덜컥덜컥 출력되는 느낌
    await anim($('slot'), [{ opacity: 0, transform: 'translateY(-20px)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: 'ease-out' });
    flaps();
    await anim(ticket, [
      { transform: 'translateY(-102%)' },
      { transform: 'translateY(-70%)', offset: .18 }, { transform: 'translateY(-68%)', offset: .26 },
      { transform: 'translateY(-38%)', offset: .46 }, { transform: 'translateY(-36%)', offset: .54 },
      { transform: 'translateY(-8%)', offset: .76 },
      { transform: 'translateY(0)' }
    ], { duration: 1500, easing: 'linear' });
    // 슬롯이 사라지고 탑승권이 살짝 내려앉음
    anim($('slot'), [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-14px)' }], { duration: 400, delay: 150 });
    $('ticketWrap').querySelector('.ticket-clip').classList.add('is-free');
    await anim(ticket, [{ transform: 'translateY(0) rotate(0)' }, { transform: 'translateY(14px) rotate(-1.2deg)' }, { transform: 'translateY(8px) rotate(-.6deg)' }],
      { duration: 650, easing: 'cubic-bezier(.3,1.4,.5,1)' });
  }
  setTimeout(() => $('pw').focus({ preventScroll: true }), 50);
}

export function bindSubmit(onTry) {
  const form = $('ticket'), btn = $('board'), input = $('pw'), msg = $('tMsg');
  input.addEventListener('input', () => { input.classList.remove('is-bad'); msg.textContent = ''; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (btn.disabled) return;
    btn.disabled = true; btn.classList.add('is-busy'); btn.querySelector('span').textContent = '확인 중';
    const ok = await onTry(input.value, $('remember').checked);
    if (!ok) {
      btn.disabled = false; btn.classList.remove('is-busy'); btn.querySelector('span').textContent = '탑승하기';
      input.classList.add('is-bad'); msg.textContent = '탑승 코드가 맞지 않아요 ✋';
      input.select();
      anim(form, [{ transform: 'translateX(0)' }, { transform: 'translateX(-12px) rotate(-1deg)' }, { transform: 'translateX(10px) rotate(.8deg)' },
        { transform: 'translateX(-7px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], { duration: 420, easing: 'ease-out', fill: 'none' });
      navigator.vibrate?.([30, 40, 30]);
    }
  });
}

function splatter(host) {
  const R = host.offsetWidth / 2;
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 6;
    const r0 = R * .9, r1 = R * (1.04 + Math.random() * .3);
    const d = document.createElement('span');
    d.className = 'drop'; d.style.width = d.style.height = s + 'px';
    host.appendChild(d);
    d.animate([
      { transform: `translate(-50%,-50%) translate(${Math.cos(a) * r0}px,${Math.sin(a) * r0}px) scale(0)` },
      { transform: `translate(-50%,-50%) translate(${Math.cos(a) * r1}px,${Math.sin(a) * r1}px) scale(1)`, opacity: .85 }
    ], { duration: 260 + Math.random() * 160, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
  }
}

function flyAcross(duration) {
  const W = innerWidth, H = innerHeight;
  const svg = $('contrail'), path = $('contrailPath'), flyer = $('flyer');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  path.setAttribute('d', `M${-0.08 * W} ${1.08 * H} C ${0.3 * W} ${0.72 * H}, ${0.55 * W} ${0.55 * H}, ${1.1 * W} ${-0.1 * H}`);
  path.style.strokeWidth = '4px';
  const L = path.getTotalLength();
  path.style.strokeDasharray = L; path.style.strokeDashoffset = L; path.style.opacity = .9;
  flyer.style.opacity = 1;
  return new Promise(res => {
    const t0 = performance.now();
    const step = now => {
      let p = Math.min(1, (now - t0) / duration);
      const e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const pt = path.getPointAtLength(e * L), pt2 = path.getPointAtLength(Math.min(L, e * L + 1));
      const ang = Math.atan2(pt2.y - pt.y, pt2.x - pt.x) * 180 / Math.PI + 90;
      const sc = 0.8 + e * 1.4;
      flyer.style.transform = `translate(${pt.x - 27}px, ${pt.y - 27}px) rotate(${ang}deg) scale(${sc})`;
      path.style.strokeDashoffset = L * (1 - e);
      if (p < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
}

export async function boardAnimation(onReveal = () => {}) {
  const gate = $('gate'), ticket = $('ticket'), stamp = $('tStamp'), stub = $('tStub');
  $('board').querySelector('span').textContent = '탑승 확인';
  $('pw').blur();
  if (reduce) {
    stamp.style.opacity = 1;
    await wait(500);
    onReveal();
    await anim(gate, [{ opacity: 1 }, { opacity: 0 }], { duration: 400 });
    gate.classList.add('is-gone');
    return;
  }
  // 1) 도장 쾅
  await anim(stamp, [
    { opacity: 0, transform: 'translateY(-30px) scale(2.6) rotate(-20deg)', filter: 'blur(8px)' },
    { opacity: .9, offset: .55 },
    { opacity: 1, transform: 'scale(1) rotate(-10deg)', filter: 'blur(0)' }
  ], { duration: 460, easing: 'cubic-bezier(.6,0,.9,.5)' });
  navigator.vibrate?.(35);
  anim(stamp, [{ transform: 'scale(.93) rotate(-10deg)' }, { transform: 'scale(1.03) rotate(-10deg)', offset: .45 }, { transform: 'scale(1) rotate(-10deg)' }], { duration: 300 });
  anim(ticket, [{ transform: 'translateY(8px) rotate(-.6deg)' }, { transform: 'translate(-5px,12px) rotate(-1deg)' }, { transform: 'translate(4px,6px) rotate(-.3deg)' },
    { transform: 'translate(-2px,9px) rotate(-.7deg)' }, { transform: 'translateY(8px) rotate(-.6deg)' }], { duration: 320 });
  splatter(stamp);
  await wait(650);

  // 2) 절취선 따라 찢기
  await anim(stub, [{ transform: 'rotate(0)' }, { transform: 'rotate(7deg)' }], { duration: 260, easing: 'cubic-bezier(.3,1.5,.6,1)' });
  anim(stub, [{ transform: 'rotate(7deg)' }, { transform: 'translateY(110vh) rotate(32deg)' }], { duration: 800, easing: 'cubic-bezier(.55,0,.9,.4)' });
  await wait(260);

  // 3) 이륙: 탑승권은 하늘로, 비행기는 비행운을 그리며 가로지름
  const fly = flyAcross(1300);
  anim(ticket, [{ transform: 'translateY(8px) rotate(-.6deg)' }, { transform: 'translate(0, 20px) rotate(2deg) scale(1.02)', offset: .2 },
    { transform: 'translate(36vw, -90vh) rotate(-24deg) scale(.35)', opacity: .2 }], { duration: 1100, easing: 'cubic-bezier(.5,0,.75,0)' });
  await wait(650);
  onReveal();
  anim(gate, [{ opacity: 1 }, { opacity: 0 }], { duration: 750, easing: 'ease' });
  await fly;
  gate.classList.add('is-gone');
}
