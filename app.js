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
const LS = 'ydp-signal', EMPTY = { taps: {}, ok: {}, bad: {}, links: {}, pins: {}, checks: {}, names: {}, places: {} };
let my = structuredClone(EMPTY), pinned = null;
const clean = (v) => { // 가져온 파일도 이 모양만 받습니다
  const o = structuredClone(EMPTY), num = Number.isFinite, id = (k) => /^[\w.,-]{3,60}$/.test(k);
  for (const [k, x] of Object.entries(v?.taps || {})) if (id(k) && id(x?.walk || '') && Array.isArray(x.taps)) { const t = x.taps.filter((q) => Array.isArray(q) && num(q[0]) && (q[1] === 0 || q[1] === 1)).map((q) => [q[0], q[1]]); const cut = (Array.isArray(x.cut) ? x.cut : []).filter((q) => Array.isArray(q) && num(q[0]) && (q[1] === 0 || q[1] === 1)).map((q) => [q[0], q[1]]); if (t.length) o.taps[k] = { walk: x.walk, taps: t, ...(cut.length ? { cut } : {}) }; }
  for (const c of ['ok', 'bad']) for (const [k, x] of Object.entries(v?.[c] || {})) if (id(k) && num(x)) o[c][k] = x;
  for (const [k, x] of Object.entries(v?.links || {})) if (id(k) && /^\d+ [NESW][NEWST]$/.test(x)) o.links[k] = x;
  for (const [k, x] of Object.entries(v?.pins || {})) if (id(k) && num(x?.[0]) && num(x?.[1])) o.pins[k] = [x[0], x[1]];
  for (const [k, x] of Object.entries(v?.checks || {})) if (id(k) && Array.isArray(x)) { const c = x.filter((q) => Array.isArray(q) && num(q[0]) && num(q[1])).map((q) => [q[0], q[1]]).slice(-20); if (c.length) o.checks[k] = c; }
  for (const [k, x] of Object.entries(v?.names || {})) if (id(k) && typeof x === 'string' && x.trim()) o.names[k] = x.trim().slice(0, 50);
  for (const [k, x] of Object.entries(v?.places || {})) if (id(k) && typeof x?.[0] === 'string' && x[0].trim() && num(x[1]) && num(x[2])) o.places[k] = [x[0].trim().slice(0, 20), x[1], x[2]];
  return o;
};
try { my = clean(JSON.parse(localStorage.getItem(LS))); } catch {}
const keep = () => { learned.clear(); try { localStorage.setItem(LS, JSON.stringify(my)); } catch { say('이 브라우저에는 기록을 저장할 수 없어요. 재고 나면 바로 파일로 저장해 주세요.'); } flag(); };
// 파일로 저장한 뒤 바뀐 것이 있는지. 사파리는 7일 동안 열지 않은 사이트의 기록을 지울 수 있어 파일이 원본 노릇을 합니다
let saved = null; try { saved = JSON.parse(localStorage.getItem(LS + '-saved')); } catch {}
const print = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; return h + '.' + s.length; };
const some = () => Object.values(my).some((v) => Object.keys(v).length), due = () => some() && saved?.mark !== print(JSON.stringify(my));
function flag() { const d = due(); $('menu').classList.toggle('due', d); $('menu').setAttribute('aria-label', d ? '기록과 자료. 파일로 저장하지 않은 기록이 있어요' : '기록과 자료'); $('kept').textContent = !some() ? '아직 기록이 없어요. 전에 저장해 둔 파일이 있으면 되살릴 수 있어요.' : !saved ? '아직 파일로 저장한 적이 없어요.' : `마지막 저장 ${md(dateOf(saved.at))} ${hm(secOf(saved.at))}${d ? '. 그 뒤에 바뀐 기록이 있어요.' : '. 모두 저장돼 있어요.'}`; }
const mark = (text) => { saved = { at: Math.round(now()), mark: print(text) }; try { localStorage.setItem(LS + '-saved', JSON.stringify(saved)); } catch {} flag(); acts(); };
async function backup() { // 휴대폰은 공유 화면(아이폰의 "파일에 저장"), 나머지는 내려받기
  const text = JSON.stringify(my), name = `신호기록-${dateOf(now())}`, tell = (t) => { say(t); $('done2').textContent = t; };
  const f = [['.json', 'application/json'], ['.txt', 'text/plain']].map(([x, type]) => new File([text], name + x, { type })).find((f) => { try { return navigator.canShare?.({ files: [f] }); } catch { return false; } });
  if (f && matchMedia('(pointer:coarse)').matches) try { await navigator.share({ files: [f] }); mark(text); return tell(`내보냈어요. "파일" 앱에 ${f.name}이 있는지 한 번 확인해 주세요.`); } catch (e) { if (e.name === 'AbortError') return tell('저장을 취소했어요. 기록은 아직 이 브라우저에만 있어요.'); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name + '.json'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  mark(text); tell(`다운로드 폴더에 ${name}.json으로 저장했어요.`);
}

// ---------- 횡단보도와 신호 ----------
const cross = WALKS.cross.map(([id, name, la, lo]) => ({ id, name, p: [la, lo] }));
const side = (c, p) => { const x = (p[1] - c[1]) * 88310, y = (p[0] - c[0]) * 111200; return Math.hypot(x, y) < 8 ? '가운데' : ['북쪽', '북동쪽', '동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽'][Math.round(mod(Math.atan2(x, y) * 180 / Math.PI, 360) / 45) % 8]; };
const naming = (p, key) => { let c = key && cross.find((x) => x.id === key.split(' ')[0]), d = 150; if (!c) for (const x of cross) { const m = meters(x.p, p) + (x.id && !plans[x.id] ? 5 : 0); if (m < d) { c = x; d = m; } } return c ? `${c.name.replace(/\(연등\)\d*/, '')} ${side(c.p, p)}` : '횡단보도'; };
const make = (id, p, dir, key, len, mine) => ({ id, p, dir, key, len, mine, name: my.names[id] || naming(p, key) + (mine ? ' (내가 추가)' : '') });
let walks = [], byId = new Map();
function assemble() {
  walks = [...WALKS.walks.map(([la, lo, dir, key, len]) => make(la.toFixed(5) + ',' + lo.toFixed(5), [la, lo], dir, key, len)), ...Object.entries(my.pins).map(([id, p]) => make(id, p, null, null, null, true))];
  byId = new Map(walks.map((w) => [w.id, w]));
}
const plans = {};
for (const [id, two] of Object.entries(PLANS.plans)) plans[id] = two.map((list) => list.map(([from, to, cycle, seen, sig]) => ({ from, to, cycle, seen: seen.map((m) => m * 60), sig })));
const keyOf = (w) => my.links[w.id] || w.key;
const record = (key, ms) => { const [id, d] = key.split(' '); return Signal.lookup(plans[id]?.[kindOf(dateOf(ms))], d, secOf(ms)); };
const learned = new Map(), around = new Map(), vouched = new Map(), FAR = 240;
function near(w, kind) { // 800m 안 교차로의 시간표, 가까운 순서
  const k = w.id + kind; if (!around.has(k)) around.set(k, cross.filter((c) => plans[c.id]?.[kind]?.length).map((c) => [meters(c.p, w.p), plans[c.id][kind]]).filter((x) => x[0] < 800).sort((a, b) => a[0] - b[0]).map((x) => x[1]));
  return around.get(k);
}
function held(w, k, m, kind, t0, t) { // 잰 때의 신호 계획이 지금도 그대로인가
  if (!m.exact) return null; const q = `${k} ${m.cycle} ${Math.round(t0)} ${kind} ${Math.floor(t / 60)}`;
  if (!vouched.has(q)) { if (vouched.size > 5000) vouched.clear(); vouched.set(q, Signal.vouch(near(w, kind), m.cycle, t0, t)); } return vouched.get(q);
}
const lastOf = (x) => x.taps.at(-1)[0];
function lesson(k) { // 잰 기록 하나에서 주기와 초록 시각. 주기가 애매하면 이웃과, 같은 때 잰 다른 기록의 주기를 참고합니다
  if (learned.has(k)) return learned.get(k); const x = my.taps[k], w = byId.get(x.walk), at = lastOf(x), kind = kindOf(dateOf(at)), hint = [];
  if (w) for (const p of near(w, kind)) { const c = Signal.planAt(p, secOf(at))?.cycle; if (c) hint.push(c); if (hint.length === 3) break; }
  for (const [j, y] of rivals(k)) { const c = Signal.learn(y.taps, hint, y.cut); if (c?.exact) hint.push(c.cycle); }
  const m = Signal.learn(x.taps, hint, x.cut); learned.set(k, m); return m;
}
const rivals = (k) => { const x = my.taps[k]; return Object.entries(my.taps).filter(([j, y]) => j !== k && y.walk === x.walk && kindOf(dateOf(lastOf(y))) === kindOf(dateOf(lastOf(x))) && Math.abs(secOf(lastOf(y)) - secOf(lastOf(x))) <= 3600); }; // 같은 신호를 비슷한 시각에 잰 다른 기록
const replaced = (k) => rivals(k).some(([j, y]) => lastOf(y) > lastOf(my.taps[k]) && lesson(j)); // 나중에 다시 쟀으면 예전 것은 쓰지 않습니다
function mineAt(w, ms) { // 직접 잰 값: 이웃 교차로가 그대로면 앞뒤 4시간, 알 수 없으면 1시간. 같은 요일 구분에서만
  const t = secOf(ms), kind = kindOf(dateOf(ms)); let best;
  for (const [k, x] of Object.entries(my.taps)) {
    if (x.walk !== w.id) continue; const last = lastOf(x), far = Math.abs(t - secOf(last)) / 60;
    if (far > FAR || kindOf(dateOf(last)) !== kind) continue;
    const m = lesson(k); if (!m || replaced(k)) continue;
    const today = dateOf(last) === dateOf(ms); if (!today && !m.exact) continue;
    const kept = held(w, k, m, kind, secOf(last), t); if (kept === false || (far > 60 && !kept)) continue;
    if (!m.exact && Math.abs(ms - last) / 1000 / m.cycle * 3 / m.laps > 10) continue; // 주기가 어긋난 채로 두면 한 바퀴마다 오차가 쌓입니다. 10초를 넘기 전에 숨깁니다
    if (!best || last > best.last) best = { ...m, last, today, kept, far };
  }
  return best && { ...Signal.at(best.cycle, best.greens, t), ...best, kind: 'mine', sure: best.sure && best.today && (best.kept || best.far <= 10) }; // 비교할 이웃이 없으면 10분 뒤부터 점선
}
function read(w, ms) {
  const m = mineAt(w, ms), k = keyOf(w), r = k && !my.bad[w.id] && record(k, ms);
  if (m && !(r && my.ok[w.id] >= m.last)) return m; // 잰 뒤에 서울시 기록과 같다고 확인했으면 여러 날로 만든 기록이 더 정확합니다
  return r ? { ...r, kind: 'seoul', sure: !!(my.ok[w.id] || my.links[w.id]) } : null;
}

// ---------- 표시 ----------
const nextTime = (w, ms) => { const s = secOf(ms); for (let x = 60 - (s % 60); s + x < DAY; x += 60) if (record(keyOf(w), ms + x * 1000)) return hm(s + x); }; // 오늘 숫자가 다시 나오는 시각
const until = (w, ms) => { const s = secOf(ms); let x = 0; while (s + x < DAY - 60 && mineAt(w, ms + x * 1000)) x += 60; return x > 60 ? hm(s + x - 60) : null; };
let pace = 1; try { pace = +localStorage.getItem(LS + '-pace') === .7 ? .7 : 1; } catch {}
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
  stripes(want, map.getZoom() >= 18); tick();
}
const zebra = L.layerGroup().addTo(map);
function stripes(want, show) { // 가까이서는 횡단보도 줄무늬를 실제 길이와 방향으로 그립니다
  zebra.clearLayers(); if (!show) return; const px = 256 * 2 ** map.getZoom() / 40075016 / Math.cos(37.52 * Math.PI / 180);
  for (const w of want.values()) if (w.dir !== null && w.dir !== undefined) { const r = w.dir * Math.PI / 180, h = (w.len || 14) / 2, dy = Math.cos(r) * h / 111200, dx = Math.sin(r) * h / 88310; L.polyline([[w.p[0] - dy, w.p[1] - dx], [w.p[0] + dy, w.p[1] + dx]], { renderer: paint, interactive: false, color: '#333', opacity: .6, weight: 5 * px, lineCap: 'butt', dashArray: `${.5 * px} ${.6 * px}` }).addTo(zebra); }
}
function tick() {
  const ms = now(); $('clock').textContent = hm(secOf(ms)) + ':' + String(Math.floor(secOf(ms) % 60)).padStart(2, '0');
  for (const [id, m] of marks) {
    const w = byId.get(id); if (!w) continue; const r = read(w, ms), c = css(r);
    if (m.big) { const e = m.l.getElement(), p = e?.firstChild; if (!p) continue; const t = '' + word(w, r); if (p.textContent !== t) p.textContent = t; if (p.className !== 'pill ' + c) p.className = 'pill ' + c; e.classList.toggle('sel', id === sel); const z = id === sel ? 9000 : r ? 5000 : 0; if (m.z !== z) m.l.setZIndexOffset((m.z = z)); }
    else if (m.c !== c) { m.c = c; m.l.setStyle({ fillColor: COLOR[c.split(' ')[0]] }); }
  }
  board(ms); for (const b of $('near').children) { const w = byId.get(b.dataset.w); if (!w) continue; const r = read(w, ms), p = b.firstChild; p.textContent = word(w, r); p.className = 'pill ' + css(r); }
}
const several = (id) => { const c = my.checks[id] || []; return c.length > 1 ? `, ${c.length}번 평균 ${(c.reduce((s, x) => s + Math.abs(x[1]), 0) / c.length).toFixed(1)}초 차이` : ''; };
function board(ms) {
  const w = byId.get(sel), r = w && read(w, ms), set = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  document.querySelector('.lamps .r').classList.toggle('on', !!r && !r.on); document.querySelector('.lamps .g').classList.toggle('on', !!r?.on); $('num').className = r ? '' : 'small';
  if (!w) { set('need', ''); set('name', '영등포구 신호 지도'); set('num', '횡단보도를 고르세요'); set('state', ''); return set('src', '지도에서 누르거나 오른쪽 위의 내 위치 버튼을 누르면 가까운 신호가 나와요.'); }
  set('name', w.name); set('num', r ? '' + Math.ceil(r.left) : my.bad[w.id] ? '예측이 맞지 않음' : keyOf(w) ? '자료 없음' : '재야 하는 신호'); set('state', r ? (r.on ? '초 뒤 빨강' : '초 뒤 초록') : '');
  const need = w.len && Math.ceil(w.len / pace), late = r?.on && need > r.left; $('need').classList.toggle('late', !!late); set('need', !need ? '' : `길이 ${w.len}m, 건너는 데 약 ${need}초${late ? '. 지금 건너기에는 짧아요' : ''}`);
  const kind = kindOf(dateOf(ms));
  set('src', r?.kind === 'seoul' ? `서울시 기록으로 계산 · 주기 ${r.cycle}초 · ${my.links[w.id] ? '직접 연결함' : my.ok[w.id] ? '현장 확인함 ' + md(dateOf(my.ok[w.id])) + several(w.id) : '현장 확인 전'}${r.far > 30 ? ` · 기록이 ${Math.round(r.far)}분 떨어져 있어 덜 정확할 수 있음` : ''}`
    : r ? `직접 잰 값 · ${r.today ? '오늘' : md(dateOf(r.last))} ${hm(secOf(r.last))} · 주기 ${Math.round(r.cycle)}초${r.today ? (r.sure ? '' : ' · 초록을 한 번 더 재면 확인됩니다') : ' · 다른 날 잰 값이라 확인 필요'}${r.kept ? ' · 근처 교차로들이 잰 때와 똑같이 돌고 있어요' : r.far > 10 ? ' · 근처에 비교할 교차로 기록이 없어 틀릴 수 있어요' : ''}`
    : my.bad[w.id] ? '현장에서 눌러 보니 예측과 달라 숫자를 숨겼어요. 신호를 재면 맞는 기록을 찾아 드려요.'
    : keyOf(w) ? (PLANS.plans[keyOf(w).split(' ')[0]]?.[kind]?.length ? `이 시간대 기록이 부족해요.${soon(w, ms)} 직접 잴 수도 있어요.` : `${KIND[kind]} 기록이 아직 없어요. 직접 잴 수 있어요.`)
    : Object.keys(my.taps).some((k) => my.taps[k].walk === w.id && lesson(k)) ? '잰 때와 시간대나 신호 계획이 달라졌어요. 지금 한 번 더 재면 이 시간대에도 숫자가 나와요.' : '서울시 기록이 없는 신호예요. 버튼을 눌러 직접 재 주세요.');
}
const soonAt = { k: '', v: '' }; // 1분에 한 번만 다시 찾습니다
const soon = (w, ms) => { const k = keyOf(w) + Math.floor(ms / 60e3); if (soonAt.k !== k) { const n = nextTime(w, ms); soonAt.k = k; soonAt.v = n ? ` 오늘은 ${n}부터 다시 나와요.` : ''; } return soonAt.v; };
const memo = () => { try { const c = map.getCenter(); localStorage.setItem(LS + '-view', JSON.stringify([+c.lat.toFixed(5), +c.lng.toFixed(5), map.getZoom(), sel])); } catch {} };
function pick(id, quiet) { if (meter && meter.walk !== id) stop(); sel = id; if (!quiet) say(''); $('add').hidden = true; acts(); nearby(); tick(); memo(); }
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
map.on('dragstart', () => setFollow(false)); map.on('moveend zoomend', () => { redraw(); if (!here) nearby(); memo(); });
map.on('click', (e) => { if (meter) return; pinned = [+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)]; $('add').hidden = map.getZoom() < 17; });
$('add').onclick = () => { const id = 'my-' + Math.round(now()); my.pins[id] = pinned; keep(); assemble(); $('add').hidden = true; redraw(); pick(id); say('신호등을 추가했어요. 이제 신호를 재 보세요.'); };

// ---------- 현장 확인과 재기 ----------
function button(t, f) { const b = document.createElement('button'); b.textContent = t; b.onclick = f; return b; }
function acts() {
  const w = byId.get(sel); $('meter').hidden = !meter; $('acts').hidden = !!meter; const list = [];
  if (w) {
    if (due() && Object.values(my.taps).some((x) => x.walk === w.id)) list.push(button('파일로 저장', backup));
    if (keyOf(w) && !my.bad[w.id]) list.push(button('방금 초록 켜짐: 맞는지 확인', () => compare(w)));
    list.push(button('신호 재기', () => { meter = { walk: w.id, id: 't-' + Math.round(now()), taps: [], cut: [] }; say(''); acts(); step(); }));
    if (my.bad[w.id]) list.push(button('다시 예측 보기', () => { delete my.bad[w.id]; keep(); acts(); tick(); }));
    if (!Object.values(my.places).some((x) => meters([x[1], x[2]], w.p) < 60)) list.push(button('장소 저장', () => { const n = prompt('장소 이름을 적어 주세요. 이 기기에만 저장됩니다.', w.name.split(' ')[0]); if (!n?.trim()) return; my.places['p-' + Math.round(now())] = [n.trim().slice(0, 20), ...w.p]; keep(); chips(); acts(); }));
    list.push(button('이름 바꾸기', () => { const n = prompt('이 횡단보도를 뭐라고 부를까요? 비우면 원래 이름으로 돌아갑니다.', w.name); if (n === null) return; if (n.trim()) my.names[w.id] = n.trim().slice(0, 50); else delete my.names[w.id]; keep(); assemble(); redraw(); nearby(); }));
    if (my.links[w.id]) list.push(button('연결 끊기', () => { delete my.links[w.id]; keep(); acts(); tick(); }));
    if (w.mine) list.push(button('추가한 신호 지우기', () => { delete my.pins[w.id]; for (const k in my.taps) if (my.taps[k].walk === w.id) delete my.taps[k]; for (const c of ['ok', 'bad', 'links', 'checks', 'names']) delete my[c][w.id]; keep(); assemble(); sel = null; acts(); redraw(); nearby(); }));
  }
  $('acts').replaceChildren(...list);
}
// 실제로 초록이 켜진 시각과 예측의 차이(초). +면 실제가 늦음
const gapTo = (key, ms) => { const r = record(key, ms); return r && (r.on ? (r.len - r.left < r.cycle / 2 ? r.len - r.left : -r.left) : -r.left); };
function compare(w) {
  const ms = now(), d = gapTo(keyOf(w), ms); if (d === null) return say('지금은 비교할 예측이 없어요. 신호를 직접 재 주세요.');
  const late = record(keyOf(w), ms).on, a = Math.abs(d).toFixed(1); my.checks[w.id] = [...(my.checks[w.id] || []), [Math.round(ms), +d.toFixed(1)]].slice(-20); keep();
  if (Math.abs(d) <= 3) { my.ok[w.id] = Math.round(ms); delete my.bad[w.id]; keep(); say(`예측과 ${a}초 차이로 맞았어요. 현장 확인으로 표시했어요.`); }
  else if (Math.abs(d) <= 6) say(`실제가 예측보다 ${a}초 ${late ? '늦었어요' : '빨랐어요'}. 버튼을 늦게 눌렀을 수 있으니 한 번 더 확인해 주세요.`);
  else { my.bad[w.id] = Math.round(ms); delete my.ok[w.id]; keep(); say('예측과 크게 달라요. 다른 횡단보도의 신호가 연결된 것 같아 숫자를 숨겼어요. "신호 재기"로 재면 맞는 기록을 찾아 드려요.'); }
  acts(); tick();
}
function step() {
  const t = meter.taps, g = t.filter((x) => x[1]).length, last = t.at(-1);
  $('step').textContent = !t.length ? '초록불이 켜지는 순간 "초록 켜짐"을 누르세요.' : g < 2 ? (last[1] ? '이제 빨간불로 바뀌는 순간 누르세요. 깜빡이는 동안은 아직 초록입니다.' : '다시 초록불이 켜지는 순간 누르세요.') : my.taps[meter.id] && !lesson(meter.id) ? '중간에 초록을 놓친 것 같아요. 빨강과 다음 초록을 한 번씩 더 누르면 계산할 수 있어요.' : g < 3 ? '숫자가 나오기 시작했어요. 초록이 한 번 더 켜질 때까지 계속 누르면 확인됩니다.' : '충분히 쟀어요. "마치기"를 누르세요.';
  $('tg').disabled = last?.[1] === 1; $('tr').disabled = !last || last[1] === 0; $('undo').disabled = !last;
}
function put() { if (meter.taps.length) my.taps[meter.id] = { walk: meter.walk, taps: [...meter.taps], ...(meter.cut.length ? { cut: [...meter.cut] } : {}) }; else delete my.taps[meter.id]; keep(); step(); tick(); }
$('tg').onclick = () => { meter.taps.push([Math.round(now()), 1]); put(); }; $('tr').onclick = () => { meter.taps.push([Math.round(now()), 0]); put(); }; $('undo').onclick = () => { meter.cut.push(meter.taps.pop()); put(); };
function match(w, taps, m) { // 잰 값과 똑같이 도는 신호가 근처 서울시 기록에 하나만 있으면 찾아 줍니다
  const G = taps.filter((x) => x[1]).map((x) => x[0]), ids = cross.map((c) => [meters(c.p, w.p), c.id]).filter((x) => x[0] < 150).sort((a, b) => a[0] - b[0]).map((x) => x[1]), hit = []; // 가까운 교차로부터
  for (const id of ids) for (const k of new Set((plans[id] || []).flat().flatMap((p) => Object.keys(p.sig)))) {
    const key = id + ' ' + k, r = record(key, G[0]); if (!r || Math.abs(r.cycle - m.cycle) > 2 && Math.abs(r.cycle - m.cycle * 2) > 2 && Math.abs(r.cycle * 2 - m.cycle) > 2) continue;
    if (G.every((ms) => Math.abs(gapTo(key, ms) ?? 99) <= 2.5) && m.greens.every(([, len]) => { const x = record(key, G[0] + 3000); return x?.on && Math.abs(x.len - len) <= 4; })) hit.push(key);
  }
  // 마주 보는 횡단보도나 바로 옆 연동 신호처럼 하루 중 95% 넘게 똑같이 도는 신호끼리는 하나로 보고 가까운 쪽을 고릅니다.
  // 근처 신호 쌍을 모두 재 보면 다른 시간이 5% 아래이거나 10% 위로 뚜렷이 갈립니다
  const twin = (a, b) => { const day = Math.floor((now() + KST) / 864e5) * 864e5 - KST; let n = 0, off = 0; for (let t = 0; t < DAY; t += 97) { const x = record(a, day + t * 1000), y = record(b, day + t * 1000); if (!x || !y) continue; n++; if (x.on !== y.on ? Math.min(x.left, y.left) > 2 && !(x.on && x.len - x.left < 2) && !(y.on && y.len - y.left < 2) : Math.abs(x.left - y.left) > 2.5) off++; } return n > 100 && off / n <= .05; };
  const cur = keyOf(w); if (hit.includes(cur)) return [cur];
  return hit.length > 1 && hit.every((k) => twin(hit[0], k)) ? [hit[0]] : hit;
}
function stop() {
  const m = meter; meter = null; acts(); if (!m?.taps.length) return; const w = byId.get(m.walk), l = lesson(m.id);
  if (!l) { delete my.taps[m.id]; keep(); tick(); return say(m.taps.filter((x) => x[1]).length < 2 ? '초록 → 빨강 → 초록까지 재야 계산할 수 있어요. 이번 기록은 저장하지 않았어요.' : '누른 간격이 맞지 않아 계산하지 못했어요. 이번 기록은 저장하지 않았어요. 다시 재 주세요.'); }
  const was = rivals(m.id).filter(([j]) => lesson(j)?.exact).sort((a, b) => lastOf(b[1]) - lastOf(a[1]))[0], o = was && lesson(was[0]), d = o && l.exact && o.cycle === l.cycle && o.greens.length === l.greens.length ? mod(l.greens[0][0] - o.greens[0][0] + l.cycle / 2, l.cycle) - l.cycle / 2 : null;
  const swap = !was ? '' : d === null ? ' 앞서 잰 값 대신 이 값을 써요.' : Math.abs(d) < .5 ? ' 앞서 잰 값과 같아요.' : ` 앞서 잰 값보다 ${Math.abs(d).toFixed(1)}초 ${d > 0 ? '늦어요' : '빨라요'}. 이제 이 값을 써요.`;
  navigator.storage?.persist?.().catch(() => {}); acts(); // 브라우저에 기록을 함부로 지우지 말라고 부탁합니다. 들어준다는 보장은 없습니다
  const hit = match(w, m.taps, l), cur = keyOf(w);
  if (hit.includes(cur)) { my.ok[w.id] = Math.round(now()); delete my.bad[w.id]; keep(); acts(); say('저장했어요. 서울시 기록과도 맞아 현장 확인으로 표시했어요.'); }
  else if (hit.length === 1) {
    say('저장했어요. 근처 서울시 기록 중에 똑같이 도는 신호가 있어요. 연결하면 다른 시간에도 숫자가 나와요.');
    $('acts').prepend(button('이 신호와 연결하기', () => { my.links[w.id] = hit[0]; my.ok[w.id] = Math.round(now()); delete my.bad[w.id]; keep(); acts(); tick(); say('연결했어요.'); }));
  } else { const u = until(w, now()); say(!l.exact ? `주기가 ${Math.round(l.cycle)}초로 나왔는데, 서울시 신호는 5초 단위라 2초쯤 어긋나게 눌린 것 같아요. 잠깐만 보여 드리니 한 번 더 재 주세요.` : `저장했어요.${swap} ${u ? `오늘 ${u}까지 숫자가 나와요.` : ''}${mineAt(w, now())?.kept ? ' 근처 교차로의 신호가 바뀌면 자동으로 멈춰요.' : ''}`); }
  tick();
}
$('done').onclick = stop;

// ---------- 기록 화면 ----------
function sheet() {
  const all = Object.entries(my.taps).sort((a, b) => b[1].taps[0][0] - a[1].taps[0][0]);
  flag(); $('done2').textContent = ''; $('sum').textContent = `현장 확인 ${Object.keys(my.ok).length}곳, 직접 잰 기록 ${all.length}개, 추가한 신호 ${Object.keys(my.pins).length}곳, 맞지 않음 ${Object.keys(my.bad).length}곳`;
  const line = (t, f) => { const li = document.createElement('li'), s = document.createElement('span'); s.textContent = t; li.append(s, button('지우기', () => { f(); keep(); assemble(); chips(); sheet(); redraw(); acts(); })); return li; };
  $('spots').replaceChildren(...Object.entries(my.places).map(([k, x]) => line(x[0], () => delete my.places[k])));
  $('checks').replaceChildren(...Object.entries(my.checks).flatMap(([k, v]) => v.map((x) => [k, x])).sort((a, b) => b[1][0] - a[1][0]).slice(0, 30).map(([k, [at, d]]) => line(`${byId.get(k)?.name || '횡단보도'} · ${md(dateOf(at))} ${hm(secOf(at))} · ${Math.abs(d) < .5 ? '차이 없음' : `${Math.abs(d)}초 ${d > 0 ? '늦음' : '빠름'}`}`, () => { my.checks[k] = my.checks[k].filter((x) => x[0] !== at); if (!my.checks[k].length) { delete my.checks[k]; delete my.ok[k]; delete my.bad[k]; } })));
  $('mine').replaceChildren(...all.map(([k, x]) => { const li = document.createElement('li'), s = document.createElement('span'), m = lesson(k), t = x.taps[0][0]; s.textContent = `${byId.get(x.walk)?.name || '횡단보도'} · ${md(dateOf(t))} ${hm(secOf(t))}${m ? ` · 주기 ${Math.round(m.cycle)}초, 초록 ${m.greens.map((g) => Math.round(g[1])).join('·')}초${replaced(k) ? ' · 다시 재서 안 씀' : ''}` : ' · 다 재지 않아 쓰지 않음'}`; li.append(s, button('지우기', () => { delete my.taps[k]; keep(); sheet(); tick(); })); return li; }));
}
const linked = WALKS.walks.filter((w) => w[3]).length;
$('data').textContent = `횡단보도 ${WALKS.walks.length}곳 가운데 ${linked}곳이 서울시 기록과 연결돼 있고, 나머지는 직접 재야 합니다. 쓴 기록: ${md(PLANS.days[0][0])}부터 ${md(PLANS.days.at(-1)[0])}까지 ${KIND.map((n, i) => `${n} ${PLANS.days.filter((d) => kindOf(d[0]) === i).length}일`).join(', ')}.`;
$('menu').onclick = () => { sheet(); $('sheet').showModal(); }; $('close').onclick = () => $('sheet').close();
$('out').onclick = backup;
$('in').onchange = async (e) => { try { const v = clean(JSON.parse(await e.target.files[0].text())), was = some(), n = Object.keys(v.taps).filter((k) => !my.taps[k]).length;
  for (const k in { ...my.ok, ...my.bad }) { delete v.ok[k]; delete v.bad[k]; } // 겹치면 지금 이 기기의 기록이 우선입니다. 예전 파일이 새 기록을 덮어쓰지 않게
  for (const k in my.checks) v.checks[k] = [...new Map([...(v.checks[k] || []), ...my.checks[k]].map((x) => [x[0], x])).values()].sort((a, b) => a[0] - b[0]).slice(-20);
  for (const c in EMPTY) my[c] = c === 'checks' ? { ...my[c], ...v[c] } : { ...v[c], ...my[c] };
  keep(); if (!was && some()) mark(JSON.stringify(my)); assemble(); chips(); redraw(); sheet(); acts(); $('done2').textContent = n ? `직접 잰 기록 ${n}개를 되살렸어요.` : '파일을 읽었어요. 새로 넣을 잰 기록은 없었어요.'; } catch { $('done2').textContent = '기록 파일을 읽지 못했어요. 신호기록 파일이 맞는지 확인해 주세요.'; } e.target.value = ''; };

// ---------- 장소 바로가기와 찾기 ----------
function visit(p, z = 18) { setFollow(false); map.setView(p, z); const f = walks.map((w) => [meters(w.p, p) + (read(w, now()) ? 0 : 30), w.id]).filter((x) => x[0] < 150).sort((a, b) => a[0] - b[0])[0]; if (f) pick(f[1], true); }
function chips() { $('chips').replaceChildren(button('전체', () => { setFollow(false); map.setView([37.5180, 126.9055], 14); }), ...Object.values(my.places).map((x) => button(x[0], () => visit([x[1], x[2]])))); }
const tidy = (n) => n.replace(/\(연등\)\d*/, '').trim();
function find() {
  const q = $('q').value.replace(/\s/g, ''), seen = new Set(), hit = [];
  for (const [n, p] of [...Object.values(my.places).map((x) => [x[0], [x[1], x[2]]]), ...cross.map((c) => [tidy(c.name), c.p])]) { if (seen.has(n) || !n.replace(/\s/g, '').includes(q)) continue; seen.add(n); hit.push([n, p, walks.filter((w) => keyOf(w) && meters(w.p, p) < 60).length]); }
  $('hits').replaceChildren(...hit.sort((a, b) => !a[2] - !b[2] || a[0].localeCompare(b[0], 'ko')).slice(0, 60).map(([n, p, c]) => { const li = document.createElement('li'), b = button(n, () => { $('find').close(); visit(p); }), s = document.createElement('span'); s.textContent = c ? `기록 있는 신호 ${c}개` : '직접 재야 함'; li.append(b, s); return li; }));
  if (!hit.length) $('hits').textContent = '찾는 이름이 없어요. 서울시 교차로 이름으로만 찾을 수 있어요.';
}
$('look').onclick = () => { $('q').value = ''; find(); $('find').showModal(); }; $('q').oninput = find; $('shut').onclick = () => $('find').close();
for (const b of document.querySelectorAll('[name=pace]')) { b.checked = +b.value === pace; b.onchange = () => { pace = +b.value; try { localStorage.setItem(LS + '-pace', pace); } catch {} tick(); }; }
if (matchMedia('(min-width:900px)').matches) L.control.zoom({ position: 'bottomleft', zoomInTitle: '확대', zoomOutTitle: '축소' }).addTo(map);
function gift() { // 주소 끝의 #add= 로 받은 장소와 이름. 물어본 뒤에만 이 기기에 넣습니다
  const h = /^#add=([\w-]+)$/.exec(location.hash); if (!h) return; let v; try { v = clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(h[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))))); } catch { return say('링크에 든 장소를 읽지 못했어요.'); }
  const P = Object.values(v.places), n = Object.keys(v.names).length; if (!P.length && !n) return;
  $('what').textContent = `장소 ${P.length}곳(${P.map((x) => x[0]).join(', ')})과 횡단보도 이름 ${n}개를 이 기기에 넣을까요?`; $('ask').showModal();
  const bye = () => { history.replaceState(null, '', location.pathname); $('ask').close(); }; $('no').onclick = bye;
  $('yes').onclick = () => { for (const [k, x] of Object.entries(v.places)) if (!Object.values(my.places).some((y) => y[0] === x[0])) my.places[k] = x; Object.assign(my.names, v.names); keep(); assemble(); chips(); redraw(); bye(); if (P[0]) visit([P[0][1], P[0][2]]); say('넣었어요. 위쪽 버튼으로 바로 갈 수 있어요.'); };
}

assemble(); chips();
try { const [la, lo, z, s] = JSON.parse(localStorage.getItem(LS + '-view')); if ([la, lo, z].every(Number.isFinite)) map.setView([la, lo], z); if (byId.has(s)) sel = s; } catch {} // 마지막에 보던 곳에서 이어 봅니다
acts(); redraw(); nearby(); gift(); addEventListener('hashchange', gift); setInterval(tick, 250);
new ResizeObserver(() => map.invalidateSize()).observe($('map'));
self.APP = { map, pick, walks: () => walks, my: () => my, read };
})();
