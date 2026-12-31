(async () => {
const $ = (id) => document.getElementById(id), KST = 9 * 3600e3, DAY = 86400, { mod } = Signal;
const now = () => Date.now() + (self.SHIFT || 0); // SHIFT는 시험할 때만 씁니다
const get = async (f) => { const r = await fetch('data/' + f); if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); };

// ---------- 지도 ----------
const map = L.map('map', { zoomControl: false, center: [37.5180, 126.9055], zoom: 14, minZoom: 11, maxZoom: 20 });
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 20, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' })
  .on('tileerror', function () { if (!this.told) { this.told = 1; say('배경 지도를 불러오지 못했어요. 신호는 그대로 볼 수 있어요.'); } }).addTo(map);
const say = (t) => { $('msg').textContent = t; };

let HOLIDAYS, PLANS, WALKS;
try { [HOLIDAYS, PLANS, WALKS] = await Promise.all(['holidays.json', 'plans.json', 'walks.json'].map(get)); }
catch { $('num').textContent = '자료를 불러오지 못했어요'; return say('인터넷 연결을 확인하고 새로고침해 주세요.'); }

// ---------- 날짜와 시각 ----------
const dateOf = (ms) => new Date(ms + KST).toISOString().slice(0, 10), secOf = (ms) => ((ms + KST) / 1000) % DAY;
const kindOf = (d) => { const w = new Date(d + 'T00:00Z').getUTCDay(); return w === 0 || HOLIDAYS.includes(d) ? 2 : w === 6 ? 1 : 0; }, KIND = ['평일', '토요일', '일요일·공휴일']; // 토요일과 일요일은 시간표가 달라 섞지 않습니다
const hm = (s) => new Date(s * 1000).toISOString().slice(11, 16), md = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8)}일(${'일월화수목금토'[new Date(d + 'T00:00Z').getUTCDay()]})`;
const meters = (a, b) => Math.hypot((a[1] - b[1]) * 88310, (a[0] - b[0]) * 111200);

// ---------- 내 기록 (이 기기에만 저장) ----------
const LS = 'ydp-signal', EMPTY = { taps: {}, ok: {}, bad: {}, links: {}, pins: {} };
let my = structuredClone(EMPTY), pinned = null;
const clean = (v) => { // 가져온 파일도 이 모양만 받습니다
  const o = structuredClone(EMPTY), num = Number.isFinite, id = (k) => /^[\w.,-]{3,60}$/.test(k);
  for (const [k, x] of Object.entries(v?.taps || {})) if (id(k) && id(x?.walk || '') && Array.isArray(x.taps)) { const t = x.taps.filter((q) => Array.isArray(q) && num(q[0]) && (q[1] === 0 || q[1] === 1)).map((q) => [q[0], q[1]]); if (t.length) o.taps[k] = { walk: x.walk, taps: t }; }
  for (const c of ['ok', 'bad']) for (const [k, x] of Object.entries(v?.[c] || {})) if (id(k) && num(x)) o[c][k] = x;
  for (const [k, x] of Object.entries(v?.links || {})) if (id(k) && /^\d+ [NESW][NEWST]$/.test(x)) o.links[k] = x;
  for (const [k, x] of Object.entries(v?.pins || {})) if (id(k) && num(x?.[0]) && num(x?.[1])) o.pins[k] = [x[0], x[1]];
  return o;
};
try { my = clean(JSON.parse(localStorage.getItem(LS))); } catch {}
const keep = () => { learned.clear(); try { localStorage.setItem(LS, JSON.stringify(my)); } catch { say('이 브라우저에는 기록을 저장할 수 없어요. 내보내기로 보관해 주세요.'); } };

// ---------- 횡단보도와 신호 ----------
const cross = WALKS.cross.map(([id, name, la, lo]) => ({ id, name, p: [la, lo] }));
const side = (c, p) => { const x = (p[1] - c[1]) * 88310, y = (p[0] - c[0]) * 111200; return Math.hypot(x, y) < 8 ? '가운데' : ['북쪽', '북동쪽', '동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽'][Math.round(mod(Math.atan2(x, y) * 180 / Math.PI, 360) / 45) % 8]; };
const naming = (p, key) => { let c = key && cross.find((x) => x.id === key.split(' ')[0]), d = 150; if (!c) for (const x of cross) { const m = meters(x.p, p) + (x.id && !plans[x.id] ? 5 : 0); if (m < d) { c = x; d = m; } } return c ? `${c.name.replace(/\(연등\)\d*/, '')} ${side(c.p, p)}` : '횡단보도'; };
const make = (id, p, dir, key, mine) => ({ id, p, dir, key, mine, name: naming(p, key) + (mine ? ' (내가 추가)' : '') });
let walks = [], byId = new Map();
function assemble() {
  walks = [...WALKS.walks.map(([la, lo, dir, key]) => make(la.toFixed(5) + ',' + lo.toFixed(5), [la, lo], dir, key)), ...Object.entries(my.pins).map(([id, p]) => make(id, p, null, null, true))];
  byId = new Map(walks.map((w) => [w.id, w]));
}
const plans = {};
for (const [id, two] of Object.entries(PLANS.plans)) plans[id] = two.map((list) => list.map(([from, to, cycle, seen, sig]) => ({ from, to, cycle, seen: seen.map((m) => m * 60), sig })));
const keyOf = (w) => my.links[w.id] || w.key;
const record = (key, ms) => { const [id, d] = key.split(' '); return Signal.lookup(plans[id]?.[kindOf(dateOf(ms))], d, secOf(ms)); };
const learned = new Map();
function mineAt(w, ms) { // 직접 잰 값: 잰 시각의 앞뒤 1시간, 같은 요일 구분에서만
  const t = secOf(ms), kind = kindOf(dateOf(ms)); let best;
  for (const [k, x] of Object.entries(my.taps)) {
    if (x.walk !== w.id) continue; const last = x.taps.at(-1)[0], gap = Math.abs(t - secOf(last)), far = Math.min(gap, DAY - gap) / 60;
    if (far > 60 || kindOf(dateOf(last)) !== kind) continue;
    if (!learned.has(k)) learned.set(k, Signal.learn(x.taps)); const m = learned.get(k); if (!m) continue;
    const today = dateOf(last) === dateOf(ms); if (!today && !m.exact) continue;
    if (!m.exact && Math.abs(ms - last) / 1000 / m.cycle * .7 > 10) continue; // 오차가 10초를 넘을 만큼 지났으면 쓰지 않습니다
    if (!best || last > best.last) best = { ...m, last, today };
  }
  return best && { ...Signal.at(best.cycle, best.greens, t), ...best, kind: 'mine', sure: best.sure && best.today };
}
function read(w, ms) {
  const m = mineAt(w, ms); if (m) return m; const k = keyOf(w); if (!k || my.bad[w.id]) return null;
  const r = record(k, ms); return r && { ...r, kind: 'seoul', sure: !!(my.ok[w.id] || my.links[w.id]) };
}

// ---------- 표시 ----------
let sel = null, follow = false, here = null, marks = new Map(), meter = null;
const dots = L.layerGroup().addTo(map), paint = L.canvas({ padding: .3 });
const css = (r) => (r ? (r.on ? 'go' : 'stop') + (r.sure ? '' : ' un') : 'no'), COLOR = { go: '#0b8f4d', stop: '#d3222a', no: '#68655d' };
const word = (w, r) => (r ? Math.ceil(r.left) : keyOf(w) && !my.bad[w.id] ? '–' : '재기');
function redraw() { // 보이는 곳만 그립니다. 멀리서 보면 점, 가까이서 보면 숫자
  const b = map.getBounds().pad(.1), big = map.getZoom() >= 17, want = new Map(walks.filter((w) => b.contains(w.p)).map((w) => [w.id, w]));
  for (const [id, m] of marks) if (!want.has(id) || m.big !== big) { dots.removeLayer(m.l); marks.delete(id); }
  for (const [id, w] of want) if (!marks.has(id)) {
    const l = big ? L.marker(w.p, { icon: L.divIcon({ className: 'box', iconSize: [50, 44], html: '<span class="pill"></span>' }), keyboard: true, title: w.name })
      : L.circleMarker(w.p, { renderer: paint, radius: map.getZoom() < 14 ? 4 : 6, weight: 1.5, color: '#fff', fillOpacity: 1 });
    l.on('click', () => { setFollow(false); pick(id); }); dots.addLayer(l); marks.set(id, { l, big });
  }
  tick();
}
function tick() {
  const ms = now();
  for (const [id, m] of marks) {
    const w = byId.get(id); if (!w) continue; const r = read(w, ms), c = css(r);
    if (m.big) { const e = m.l.getElement(), p = e?.firstChild; if (!p) continue; const t = '' + word(w, r); if (p.textContent !== t) p.textContent = t; if (p.className !== 'pill ' + c) p.className = 'pill ' + c; e.classList.toggle('sel', id === sel); const z = id === sel ? 9000 : r ? 5000 : 0; if (m.z !== z) m.l.setZIndexOffset((m.z = z)); }
    else if (m.c !== c) { m.c = c; m.l.setStyle({ fillColor: COLOR[c.split(' ')[0]] }); }
  }
  board(ms); for (const b of $('near').children) { const w = byId.get(b.dataset.w); if (!w) continue; const r = read(w, ms), p = b.firstChild; p.textContent = word(w, r); p.className = 'pill ' + css(r); }
}
function board(ms) {
  const w = byId.get(sel), r = w && read(w, ms), set = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  document.querySelector('.lamps .r').classList.toggle('on', !!r && !r.on); document.querySelector('.lamps .g').classList.toggle('on', !!r?.on); $('num').className = r ? '' : 'small';
  if (!w) { set('name', '영등포구 신호 지도'); set('num', '횡단보도를 고르세요'); set('state', ''); return set('src', '지도에서 누르거나 오른쪽 위의 내 위치 버튼을 누르면 가까운 신호가 나와요.'); }
  set('name', w.name); set('num', r ? '' + Math.ceil(r.left) : my.bad[w.id] ? '예측이 맞지 않음' : keyOf(w) ? '자료 없음' : '재야 하는 신호'); set('state', r ? (r.on ? '초 뒤 빨강' : '초 뒤 초록') : '');
  const kind = kindOf(dateOf(ms));
  set('src', r?.kind === 'seoul' ? `서울시 기록으로 계산 · 주기 ${r.cycle}초 · ${my.links[w.id] ? '직접 연결함' : my.ok[w.id] ? '현장 확인함 ' + md(dateOf(my.ok[w.id])) : '현장 확인 전'}${r.far > 30 ? ` · 기록이 ${Math.round(r.far)}분 떨어져 있어 덜 정확할 수 있음` : ''}`
    : r ? `직접 잰 값 · ${r.today ? '오늘' : md(dateOf(r.last))} ${hm(secOf(r.last))} · 주기 ${Math.round(r.cycle)}초${r.today ? (r.sure ? '' : ' · 초록을 한 번 더 재면 확인됩니다') : ' · 다른 날 잰 값이라 확인 필요'}`
    : my.bad[w.id] ? '현장에서 눌러 보니 예측과 달라 숫자를 숨겼어요. 신호를 재면 맞는 기록을 찾아 드려요.'
    : keyOf(w) ? (PLANS.plans[keyOf(w).split(' ')[0]]?.[kind]?.length ? '이 시간대 기록이 부족해요. 직접 잴 수 있어요.' : `${KIND[kind]} 기록이 아직 없어요. 직접 잴 수 있어요.`)
    : '서울시 기록과 연결되지 않은 신호예요. 버튼을 눌러 직접 재 주세요.');
}
function pick(id, quiet) { if (meter && meter.walk !== id) stop(); sel = id; if (!quiet) say(''); $('add').hidden = true; acts(); nearby(); tick(); }
function nearby() { // 내 위치(없으면 지도 가운데)에서 가까운 신호 4개
  const o = here || [map.getCenter().lat, map.getCenter().lng], list = walks.map((w) => [meters(w.p, o), w]).filter((x) => x[0] < 400).sort((a, b) => a[0] - b[0]).slice(0, 4);
  $('near').replaceChildren(...list.map(([d, w]) => { const b = document.createElement('button'), p = document.createElement('span'); p.className = 'pill'; b.dataset.w = w.id; b.setAttribute('aria-pressed', w.id === sel); b.title = w.name; b.append(p, `${side(o, w.p)} ${Math.round(d)}m`.replace('가운데 ', '')); b.onclick = () => { setFollow(false); pick(w.id); map.panTo(w.p); }; return b; }));
  return list[0];
}

// ---------- 내 위치 ----------
let watch = null, dot = null, ring = null, lost = false;
function setFollow(v) { follow = v; $('me').setAttribute('aria-pressed', v); }
$('me').onclick = () => {
  if (!navigator.geolocation) return say('이 브라우저는 위치를 지원하지 않아요.');
  setFollow(true); if (here) { map.setView(here, Math.max(18, map.getZoom())); near1(); }
  if (watch !== null) return; say('위치를 찾고 있어요.');
  watch = navigator.geolocation.watchPosition((g) => {
    const first = !here; here = [g.coords.latitude, g.coords.longitude]; if (first || lost) { lost = false; say(''); }
    if (!dot) { ring = L.circle(here, { radius: 10, weight: 0, fillColor: '#1766d1', fillOpacity: .15, interactive: false }).addTo(map); dot = L.marker(here, { icon: L.divIcon({ className: 'here', iconSize: [22, 22] }), zIndexOffset: -5000, interactive: false, keyboard: false }).addTo(map); }
    dot.setLatLng(here); ring.setLatLng(here).setRadius(Math.min(g.coords.accuracy || 10, 200));
    if (follow) { map.setView(here, first ? 18 : map.getZoom()); near1(); } else nearby();
  }, (e) => {
    if (e.code !== 1) { lost = true; return say('위치 신호가 약해요. 잡히면 자동으로 이어져요.'); } // 잠깐 끊긴 것이면 계속 기다립니다
    navigator.geolocation.clearWatch(watch); watch = null; setFollow(false); say('위치 권한이 꺼져 있어요. 브라우저 설정에서 이 사이트의 위치를 허용해 주세요.');
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
};
function near1() { // 따라가는 동안에는 가장 가까운 신호를 자동으로 고릅니다. 재는 중에는 바꾸지 않습니다
  const f = nearby(); if (meter) return; if (!f) return say('가까운 영등포구 신호가 없어요.');
  const cur = byId.get(sel); if (!cur || meters(cur.p, here) > f[0] + 8) pick(f[1].id, true); // 비슷한 거리에서 왔다 갔다 하지 않게 8m 여유
}
map.on('dragstart', () => setFollow(false)); map.on('moveend zoomend', () => { redraw(); if (!here) nearby(); });
map.on('click', (e) => { if (meter) return; pinned = [+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)]; $('add').hidden = map.getZoom() < 17; });
$('add').onclick = () => { const id = 'my-' + Math.round(now()); my.pins[id] = pinned; keep(); assemble(); $('add').hidden = true; redraw(); pick(id); say('신호등을 추가했어요. 이제 신호를 재 보세요.'); };

// ---------- 현장 확인과 재기 ----------
function button(t, f) { const b = document.createElement('button'); b.textContent = t; b.onclick = f; return b; }
function acts() {
  const w = byId.get(sel); $('meter').hidden = !meter; $('acts').hidden = !!meter; const list = [];
  if (w) {
    if (keyOf(w) && !my.bad[w.id]) list.push(button('방금 초록 켜짐: 맞는지 확인', () => compare(w)));
    list.push(button('신호 재기', () => { meter = { walk: w.id, id: 't-' + Math.round(now()), taps: [] }; say(''); acts(); step(); }));
    if (my.bad[w.id]) list.push(button('다시 예측 보기', () => { delete my.bad[w.id]; keep(); acts(); tick(); }));
    if (my.links[w.id]) list.push(button('연결 끊기', () => { delete my.links[w.id]; keep(); acts(); tick(); }));
    if (w.mine) list.push(button('추가한 신호 지우기', () => { delete my.pins[w.id]; for (const k in my.taps) if (my.taps[k].walk === w.id) delete my.taps[k]; for (const c of ['ok', 'bad', 'links']) delete my[c][w.id]; keep(); assemble(); sel = null; acts(); redraw(); nearby(); }));
  }
  $('acts').replaceChildren(...list);
}
// 실제로 초록이 켜진 시각과 예측의 차이(초). +면 실제가 늦음
const gapTo = (key, ms) => { const r = record(key, ms); return r && (r.on ? (r.len - r.left < r.cycle / 2 ? r.len - r.left : -r.left) : -r.left); };
function compare(w) {
  const ms = now(), d = gapTo(keyOf(w), ms); if (d === null) return say('지금은 비교할 예측이 없어요. 신호를 직접 재 주세요.');
  const late = record(keyOf(w), ms).on, a = Math.abs(d).toFixed(1);
  if (Math.abs(d) <= 3) { my.ok[w.id] = Math.round(ms); delete my.bad[w.id]; keep(); say(`예측과 ${a}초 차이로 맞았어요. 현장 확인으로 표시했어요.`); }
  else if (Math.abs(d) <= 6) say(`실제가 예측보다 ${a}초 ${late ? '늦었어요' : '빨랐어요'}. 버튼을 늦게 눌렀을 수 있으니 한 번 더 확인해 주세요.`);
  else { my.bad[w.id] = Math.round(ms); delete my.ok[w.id]; keep(); say('예측과 크게 달라요. 다른 횡단보도의 신호가 연결된 것 같아 숫자를 숨겼어요. "신호 재기"로 재면 맞는 기록을 찾아 드려요.'); }
  acts(); tick();
}
function step() {
  const t = meter.taps, g = t.filter((x) => x[1]).length, last = t.at(-1);
  $('step').textContent = !t.length ? '초록불이 켜지는 순간 "초록 켜짐"을 누르세요.' : g < 2 ? (last[1] ? '이제 빨간불로 바뀌는 순간 누르세요. 깜빡이는 동안은 아직 초록입니다.' : '다시 초록불이 켜지는 순간 누르세요.') : g < 3 ? '숫자가 나오기 시작했어요. 초록이 한 번 더 켜질 때까지 계속 누르면 확인됩니다.' : '충분히 쟀어요. "마치기"를 누르세요.';
  $('tg').disabled = last?.[1] === 1; $('tr').disabled = !last || last[1] === 0; $('undo').disabled = !last;
}
function put() { if (meter.taps.length) my.taps[meter.id] = { walk: meter.walk, taps: [...meter.taps] }; else delete my.taps[meter.id]; keep(); step(); tick(); }
$('tg').onclick = () => { meter.taps.push([Math.round(now()), 1]); put(); }; $('tr').onclick = () => { meter.taps.push([Math.round(now()), 0]); put(); }; $('undo').onclick = () => { meter.taps.pop(); put(); };
function match(w, taps, m) { // 잰 값과 똑같이 도는 신호가 근처 서울시 기록에 하나만 있으면 찾아 줍니다
  const G = taps.filter((x) => x[1]).map((x) => x[0]), ids = cross.filter((c) => meters(c.p, w.p) < 150).map((c) => c.id), hit = [];
  for (const id of ids) for (const k of new Set((plans[id] || []).flat().flatMap((p) => Object.keys(p.sig)))) {
    const key = id + ' ' + k, r = record(key, G[0]); if (!r || Math.abs(r.cycle - m.cycle) > 2 && Math.abs(r.cycle - m.cycle * 2) > 2 && Math.abs(r.cycle * 2 - m.cycle) > 2) continue;
    if (G.every((ms) => Math.abs(gapTo(key, ms) ?? 99) <= 2.5) && m.greens.every(([, len]) => { const x = record(key, G[0] + 3000); return x?.on && Math.abs(x.len - len) <= 4; })) hit.push(key);
  }
  // 마주 보는 횡단보도처럼 하루 종일 똑같이 도는 신호끼리는 어느 쪽이든 같으므로 하나로 봅니다
  const twin = (a, b) => { const day = Math.floor((now() + KST) / 864e5) * 864e5 - KST; for (let t = 0; t < DAY; t += 97) { const x = record(a, day + t * 1000), y = record(b, day + t * 1000); if (x && y && (x.on !== y.on ? Math.min(x.left, y.left) > 2 && !(x.on && x.len - x.left < 2) && !(y.on && y.len - y.left < 2) : Math.abs(x.left - y.left) > 2.5)) return false; } return true; };
  const cur = keyOf(w); if (hit.includes(cur)) return [cur];
  return hit.length > 1 && hit.every((k) => twin(hit[0], k)) ? [hit[0]] : hit;
}
function stop() {
  const m = meter; meter = null; acts(); if (!m?.taps.length) return; const w = byId.get(m.walk), l = Signal.learn(m.taps);
  if (!l) { delete my.taps[m.id]; keep(); tick(); return say('초록 → 빨강 → 초록까지 재야 계산할 수 있어요. 이번 기록은 저장하지 않았어요.'); }
  const hit = match(w, m.taps, l), cur = keyOf(w);
  if (hit.includes(cur)) { my.ok[w.id] = Math.round(now()); delete my.bad[w.id]; keep(); acts(); say('저장했어요. 서울시 기록과도 맞아 현장 확인으로 표시했어요.'); }
  else if (hit.length === 1) {
    say('저장했어요. 근처 서울시 기록 중에 똑같이 도는 신호가 있어요. 연결하면 다른 시간에도 숫자가 나와요.');
    $('acts').prepend(button('이 신호와 연결하기', () => { my.links[w.id] = hit[0]; delete my.bad[w.id]; keep(); acts(); tick(); say('연결했어요.'); }));
  } else say('저장했어요. 잰 시각의 앞뒤 1시간 동안 숫자가 나와요.');
  tick();
}
$('done').onclick = stop;

// ---------- 기록 화면 ----------
function sheet() {
  const all = Object.entries(my.taps).sort((a, b) => b[1].taps[0][0] - a[1].taps[0][0]);
  $('sum').textContent = `현장 확인 ${Object.keys(my.ok).length}곳, 직접 잰 기록 ${all.length}개, 추가한 신호 ${Object.keys(my.pins).length}곳, 맞지 않음 ${Object.keys(my.bad).length}곳`;
  $('mine').replaceChildren(...all.map(([k, x]) => { const li = document.createElement('li'), s = document.createElement('span'), m = Signal.learn(x.taps), t = x.taps[0][0]; s.textContent = `${byId.get(x.walk)?.name || '횡단보도'} · ${md(dateOf(t))} ${hm(secOf(t))}${m ? ` · 주기 ${Math.round(m.cycle)}초` : ''}`; li.append(s, button('지우기', () => { delete my.taps[k]; keep(); sheet(); tick(); })); return li; }));
}
const linked = WALKS.walks.filter((w) => w[3]).length;
$('data').textContent = `횡단보도 ${WALKS.walks.length}곳 가운데 ${linked}곳이 서울시 기록과 연결돼 있고, 나머지는 직접 재야 합니다. 쓴 기록: ` + PLANS.days.map(([d, n]) => md(d) + (n < 100 ? ' 일부' : '')).join(', ') + '.';
$('menu').onclick = () => { sheet(); $('sheet').showModal(); }; $('close').onclick = () => $('sheet').close();
$('out').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(my)], { type: 'application/json' })); a.download = `신호기록-${dateOf(now())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
$('in').onchange = async (e) => { try { const v = clean(JSON.parse(await e.target.files[0].text())); for (const c in EMPTY) Object.assign(my[c], v[c]); keep(); assemble(); redraw(); sheet(); } catch { $('sum').textContent = '기록 파일을 읽지 못했어요.'; } e.target.value = ''; };

assemble(); acts(); redraw(); nearby(); setInterval(tick, 250);
new ResizeObserver(() => map.invalidateSize()).observe($('map'));
self.APP = { map, pick, walks: () => walks, my: () => my, read };
})();
