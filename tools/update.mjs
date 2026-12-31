// T-Data에 새 날짜가 올라왔으면 받아서 영등포구만 뽑고 시간표를 다시 만듭니다. GitHub Actions가 날마다 돌립니다
// 사용법: node tools/update.mjs   (새 자료가 없으면 아무것도 바꾸지 않고 끝납니다)
import { spawnSync } from 'node:child_process';
import { appendFileSync, openAsBlob, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import '../engine.js';
const SITE = 'https://t-data.seoul.go.kr/dataprovide/', PAGE = SITE + 'trafficdataviewfile.do?data_id=10382';
const at = (f) => fileURLToPath(new URL('../' + f, import.meta.url)), json = (f) => JSON.parse(readFileSync(at(f))), DAYS = at('data/days');
const RECENT = 10, KEEP = 70; // 최근 10일 안에서 빠진 날을 채우고, 70일이 지난 기록은 지웁니다(토요일 8번이면 56일)
const ago = (d) => (Date.now() + 9 * 36e5 - Date.parse(d + 'T00:00Z')) / 864e5, dash = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
const HOLIDAYS = json('data/holidays.json'), kindOf = (d) => { const w = new Date(d + 'T00:00Z').getUTCDay(); return w === 0 || HOLIDAYS.includes(d) ? 2 : w === 6 ? 1 : 0; }, KIND = ['평일', '토요일', '일요일·공휴일'];
const curl = (...a) => spawnSync('curl', ['-sS', '--http1.1', '--fail', '--connect-timeout', '30', '--speed-limit', '20000', '--speed-time', '90', ...a], { encoding: 'utf8', maxBuffer: 1e8 });
const nap = (s) => new Promise((r) => setTimeout(r, s * 1000));
async function tries(f, what) { let e; for (let i = 0; i < 5; i++) { try { return await f(); } catch (x) { e = x; console.log(`${what} 다시 시도(${i + 1}): ${x.message}`); await nap(10 * 2 ** i); } } throw e; }

// ---------- 새 날짜 찾기 ----------
const page = await tries(() => { const r = curl('-m', '60', PAGE); if (r.status) throw new Error(r.stderr.trim()); return r.stdout; }, '목록 읽기');
const list = [...page.matchAll(/<option value="(\d+)">\s*signalPhaseTimeFusion_(\d{8})\.zip/g)].map(([, id, d]) => [d, id]);
if (!list.length) throw new Error('T-Data 목록에서 날짜를 찾지 못했습니다. 페이지 모양이 바뀐 것 같습니다.');
const have = new Set(readdirSync(DAYS).map((f) => f.slice(0, 8))), todo = list.filter(([d]) => !have.has(d) && ago(dash(d)) < RECENT).sort();
console.log('목록', list.length + '일,', '가장 최근', list.map((x) => x[0]).sort().at(-1) + ',', '새 날짜', todo.map((x) => x[0]).join(' ') || '없음');
if (!todo.length) process.exit(0);
for (const [d] of todo) if (!HOLIDAYS.some((h) => h.startsWith(d.slice(0, 4)))) throw new Error(d.slice(0, 4) + '년 공휴일이 data/holidays.json에 없습니다.');

// ---------- 시간표 점검: 숫자가 나오는 시간과, 어떤 날의 실제 기록과 맞는 비율 ----------
const open = () => { const P = json('data/plans.json').plans, K = [...new Set(json('data/walks.json').walks.map((w) => w[3]).filter(Boolean))], memo = new Map(); return { K, plan: (id, q) => { const k = id + q; if (!memo.has(k)) memo.set(k, (P[id]?.[q] || []).map(([from, to, cycle, seen, sig]) => ({ from, to, cycle, seen: seen.map((m) => m * 60), sig }))); return memo.get(k); } }; };
const shown = ({ K, plan }) => KIND.map((_, q) => { let n = 0; for (const k of K) { const [id, d] = k.split(' '); for (let t = 0; t < 86400; t += 600) if (Signal.lookup(plan(id, q), d, t)) n++; } return n / K.length / 1.44; });
function score({ K, plan }, day) {
  let ok = 0, n = 0; for (const k of K) { const [id, d] = k.split(' '), p = plan(id, kindOf(day.date)); for (const [a, b, on] of day.sig[k] || []) for (let t = Math.ceil(a + 3); t <= b - 3; t += 3) { const r = Signal.lookup(p, d, t); if (!r) continue; n++; if (r.on === on) ok++; } }
  return n > 1000 ? 100 * ok / n : null;
}

// ---------- 받아서 줄이기 ----------
const ids = json('data/places.json').cross.map((c) => c[0]), added = [];
for (const [d, id] of todo) try {
  const zip = join(tmpdir(), d + '.zip'), head = zip + '.head';
  const day = await tries(async () => {
    const r = curl('-D', head, '-e', PAGE, '-o', zip, SITE + 'download.do?id=' + id); if (r.status) throw new Error(r.stderr.trim());
    const want = Number(/content-length: *(\d+)/i.exec(readFileSync(head, 'latin1'))?.[1]), got = statSync(zip).size; if (want && want !== got) throw new Error(`받다가 끊김 ${got}/${want}`);
    console.log(d, '받음', (got / 1e6).toFixed(0) + 'MB'); return Signal.digest(await openAsBlob(zip), ids);
  }, d).finally(() => { rmSync(zip, { force: true }); rmSync(head, { force: true }); });
  const n = Object.keys(day.sig).length; if (day.date !== dash(d)) throw new Error('파일 이름과 안의 날짜가 다름 ' + day.date); if (n < 150) throw new Error(`신호가 ${n}개뿐이라 쓰지 않음`);
  writeFileSync(join(DAYS, d + '.json.gz'), gzipSync(JSON.stringify([day]), { level: 9 })); added.push(day); console.log(d, '줄임, 신호', n + '개');
} catch (e) { console.log(`::warning::${d} 넣지 못함: ${e.message}`); }
if (!added.length) throw new Error('새 날짜를 하나도 넣지 못했습니다.');

// ---------- 다시 만들고, 나빠졌으면 멈추기 ----------
const known = new Set(json('data/plans.json').days.map((x) => x[0])), old = open(), before = shown(old), guess = added.map((d) => [d.date, known.has(d.date) ? undefined : score(old, d)]); // 그날을 모르는 시간표로 맞혀 본 결과
for (const f of readdirSync(DAYS)) if (ago(dash(f.slice(0, 8))) > KEEP) rmSync(join(DAYS, f));
const made = spawnSync(process.execPath, [at('tools/build.mjs'), ...readdirSync(DAYS).sort().map((f) => join(DAYS, f))], { stdio: 'inherit' }); if (made.status) throw new Error('시간표를 만들지 못했습니다.');
const next = open(), after = shown(next), f1 = (v) => v.map((x, i) => `${KIND[i]} ${x.toFixed(0)}%`).join(', ');
if (next.K.length < old.K.length * .95) throw new Error(`연결된 신호가 ${old.K.length}개에서 ${next.K.length}개로 줄어 올리지 않습니다.`);
if (after.some((x, i) => x < before[i] - 8)) throw new Error(`숫자가 나오는 시간이 크게 줄어 올리지 않습니다. 전: ${f1(before)} / 후: ${f1(after)}`);
const say = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`, lines = [...guess.map(([d, s]) => `- ${say(d)}(${KIND[kindOf(d)]}): ${s === undefined ? '이미 시간표에 쓰던 날짜를 다시 받음' : s === null ? '비교할 기록이 적음' : `이 날을 넣기 전 시간표로 맞혀 보니 ${s.toFixed(1)}% 맞음`}`), `- 숫자가 나오는 시간: ${f1(after)}`];
const message = `${added.map((d) => say(d.date)).join(', ')} 신호 기록 반영\n\n${lines.join('\n')}\n`; console.log(message);
if (process.env.COMMIT_FILE) writeFileSync(process.env.COMMIT_FILE, message);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message);
