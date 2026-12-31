// 하루치 요약 파일들 → data/plans.json(시간표), data/walks.json(횡단보도와 신호 연결)
// 사용법: node tools/build.mjs 요약1.json 요약2.json.gz ...
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import '../engine.js';
const HOLIDAYS = JSON.parse(readFileSync(new URL('../data/holidays.json', import.meta.url)));
const kindOf = (d) => { const w = new Date(d + 'T00:00Z').getUTCDay(); return w === 0 || HOLIDAYS.includes(d) ? 2 : w === 6 ? 1 : 0; }; // 0 평일, 1 토요일, 2 일요일·공휴일. 토요일과 일요일은 시간표가 다릅니다

if (!isMainThread) {
  const { days, jobs } = workerData;
  for (const [id, kind] of jobs) {
    const own = days.filter((d) => kindOf(d.date) === kind && Object.keys(d.sig).some((k) => k.startsWith(id + ' '))).slice(-8);
    let plan = []; try { if (own.length) plan = Signal.fit(own, id); } catch (e) { console.error(id, e.message); }
    // [시작, 끝, 주기, 근거 시각(분), 방향별 [초록 시작, 길이]...]
    parentPort.postMessage([id, kind, plan.filter((p) => Object.keys(p.sig).length).map((p) => [p.from, p.to, p.cycle, [...new Set(p.seen.map((s) => Math.round(s / 300) * 5))], Object.fromEntries(Object.entries(p.sig).map(([k, v]) => [k.split(' ')[1], v]))])]);
  }
} else {
  const load = (f) => { const b = readFileSync(f), v = JSON.parse(b[0] === 31 ? gunzipSync(b) : b); return Array.isArray(v) ? v : [v]; };
  const merged = new Map(); // 같은 날짜 파일은 교차로별로 합칩니다
  for (const d of process.argv.slice(2).flatMap(load)) { const m = merged.get(d.date) || { date: d.date, sig: {}, clash: {} }; Object.assign(m.sig, d.sig); Object.assign(m.clash, d.clash); merged.set(d.date, m); }
  const days = [...merged.values()].sort((a, b) => a.date.localeCompare(b.date));
  const { cross, walk } = JSON.parse(readFileSync(new URL('../data/places.json', import.meta.url)));
  const ids = cross.map((c) => c[0]).filter((id) => days.some((d) => Object.keys(d.sig).some((k) => k.startsWith(id + ' '))));
  const jobs = ids.flatMap((id) => [[id, 0], [id, 1], [id, 2]]), n = Math.min(availableParallelism(), 8), plans = {};
  await Promise.all(Array.from({ length: n }, (_, w) => new Promise((ok, no) => {
    const t = new Worker(new URL(import.meta.url), { workerData: { days, jobs: jobs.filter((_, i) => i % n === w) } });
    t.on('message', ([id, kind, p]) => { (plans[id] ||= [[], [], []])[kind] = p; }).on('error', no).on('exit', ok);
  })));

  // ---------- 신호와 횡단보도 연결 ----------
  // 기록의 방향(예: NE)은 걷는 방향이고, 횡단보도는 교차로 중심에서 그 왼쪽(-90도)에 있습니다.
  // 신길삼거리에서 차량 신호와 맞춰 확인한 규칙이며, 현장 확인 전까지는 추정입니다.
  const DIR = { NT: 0, NE: 45, ET: 90, SE: 135, ST: 180, SW: 225, WT: 270, NW: 315 }, { mod } = Signal;
  const turn = (a, b, n) => { const x = mod(a - b, n); return Math.min(x, n - x); };
  const link = new Map(), dirs = {}; // 횡단보도 번호 → {key, cost}
  for (const d of days) for (const k in d.sig) { const c = d.clash?.[k]; const e = (dirs[k] ||= [0, 0]); if (c) { e[0] += c[0]; e[1] += c[1]; } }
  let odd = 0;
  const pairs = [];
  for (const [id, , la, lo] of cross) {
    const codes = Object.keys(dirs).filter((k) => k.startsWith(id + ' ')).filter((k) => { const [n, x] = dirs[k]; const bad = n && x / n > .05; odd += bad; return !bad; });
    if (!codes.length) continue;
    const near = walk.map((w, i) => { const x = (w[1] - lo) * 88310, y = (w[0] - la) * 111200; return { i, d: Math.hypot(x, y), b: mod(Math.atan2(x, y) * 180 / Math.PI, 360), h: w[2] }; }).filter((w) => w.d <= 60);
    for (const k of codes) for (const w of near) {
      const a = DIR[k.split(' ')[1]], skew = w.h === undefined ? 25 : turn(w.h, a, 180), side = turn(w.b, a - 90, 360);
      const only = codes.length === 1 && w.d < 15; // 횡단보도 하나짜리 신호는 중심에 바로 붙어 있어 방위가 뜻이 없습니다
      if (skew <= 35 && (only || side <= 65)) pairs.push({ k, i: w.i, cost: skew + (only ? 0 : side * .6) + w.d * .5 });
    }
  }
  // 가장 잘 맞는 것부터 하나씩 짝짓습니다
  const used = new Set();
  for (const p of pairs.sort((a, b) => a.cost - b.cost)) if (!link.has(p.i) && !used.has(p.k)) { link.set(p.i, p); used.add(p.k); }
  // 둘 다 비슷하게 맞으면 어느 쪽인지 모르므로 연결하지 않습니다
  for (const [i, p] of link) if (pairs.some((q) => q.i === i && q.k !== p.k && q.cost < p.cost + 8)) link.delete(i);
  const hand = JSON.parse(readFileSync(new URL('../data/links.json', import.meta.url))); // 사람이 정한 연결이 먼저입니다
  const walks = walk.map((w, i) => { const id = w[0].toFixed(5) + ',' + w[1].toFixed(5), k = hand[id] ?? link.get(i)?.k; return [w[0], w[1], w[2] ?? null, k ?? null, w[3] ?? null]; }); // [위도, 경도, 건너는 방향, 신호, 길이(m)]
  writeFileSync(new URL('../data/plans.json', import.meta.url), JSON.stringify({ days: days.map((d) => [d.date, Object.keys(d.sig).length]), plans }));
  writeFileSync(new URL('../data/walks.json', import.meta.url), JSON.stringify({ cross: [...cross.map(([id, name, la, lo]) => [id, name.trim(), la, lo]), ...JSON.parse(readFileSync(new URL('../data/names.json', import.meta.url))).map((x) => ['', ...x])], walks }));
  const full = days.filter((d) => Object.keys(d.sig).length > 100);
  console.log('날짜', days.map((d) => d.date + '(' + Object.keys(d.sig).length + ')').join(' '), '| 방향이 이상한 신호', odd, '| 연결', walks.filter((w) => w[3]).length, '/', walks.length);
}
