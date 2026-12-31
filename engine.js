// 서울 T-Data "신호제어기 신호 및 잔여시간" 기록에서 보행 신호의 주기를 찾아 지금 색과 남은 초를 계산합니다.
// 브라우저(페이지, 워커)와 Node가 같은 코드를 씁니다. 시각은 모두 한국 시각 자정부터 센 초입니다.
(function (root) {
  const DAY = 86400, KST = 9 * 3600;
  const DIRS = ['NT', 'NE', 'ET', 'SE', 'ST', 'SW', 'WT', 'NW'];
  const mod = (a, n) => ((a % n) + n) % n;

  // ---------- 1. ZIP 안의 CSV를 풀면서 필요한 교차로 줄만 고르기 ----------
  // ZIP 끝의 목차를 읽어 압축된 구간을 찾습니다. 4GB가 넘는 파일(ZIP64)도 읽습니다.
  async function locate(blob) {
    const bytes = async (a, b) => new DataView(await blob.slice(a, b).arrayBuffer());
    const size = blob.size, tailAt = Math.max(0, size - 66000), tail = await bytes(tailAt, size);
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('ZIP 파일이 아니거나 다운로드가 덜 된 파일이에요.');
    let dirAt = tail.getUint32(e + 16, true), dirLen = tail.getUint32(e + 12, true), count = tail.getUint16(e + 10, true);
    if (e >= 20 && tail.getUint32(e - 20, true) === 0x07064b50) {
      const at = Number(tail.getBigUint64(e - 12, true)), z = await bytes(at, at + 56);
      count = Number(z.getBigUint64(32, true)); dirLen = Number(z.getBigUint64(40, true)); dirAt = Number(z.getBigUint64(48, true));
    }
    const d = await bytes(dirAt, dirAt + dirLen);
    for (let p = 0, n = 0; n < count; n++) {
      if (d.getUint32(p, true) !== 0x02014b50) break;
      const method = d.getUint16(p + 10, true), nameLen = d.getUint16(p + 28, true), extraLen = d.getUint16(p + 30, true), noteLen = d.getUint16(p + 32, true);
      let packed = d.getUint32(p + 20, true), full = d.getUint32(p + 24, true), at = d.getUint32(p + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(d.buffer, p + 46, nameLen));
      for (let x = p + 46 + nameLen, end = x + extraLen; x + 4 <= end;) {
        const id = d.getUint16(x, true), len = d.getUint16(x + 2, true);
        if (id === 1) {
          let q = x + 4;
          if (full === 0xffffffff) { full = Number(d.getBigUint64(q, true)); q += 8; }
          if (packed === 0xffffffff) { packed = Number(d.getBigUint64(q, true)); q += 8; }
          if (at === 0xffffffff) at = Number(d.getBigUint64(q, true));
        }
        x += 4 + len;
      }
      if (/\.csv$/i.test(name)) {
        const h = await bytes(at, at + 30), start = at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        return { data: blob.slice(start, start + packed), packed: method === 8, full };
      }
      p += 46 + nameLen + extraLen + noteLen;
    }
    throw new Error('ZIP 안에 CSV 파일이 없어요.');
  }

  // ids에 있는 교차로의 줄만 row(열 이름 → 값 함수)로 넘깁니다
  async function eachRow(blob, ids, onRow, onProgress = () => {}) {
    const { data, packed, full } = await locate(blob);
    const reader = (packed ? data.stream().pipeThrough(new DecompressionStream('deflate-raw')) : data.stream()).getReader();
    const text = new TextDecoder(), want = new Set(ids);
    let head, col, idCol, rest = new Uint8Array(0), done = 0, lines = 0, told = 0;
    const line = (b, s, e) => {
      if (e > s && b[e - 1] === 13) e--;
      if (e <= s) return;
      if (!head) {
        head = text.decode(b.subarray(s, e)).replace(/^\uFEFF/, '').split(',').map((x) => x.replace(/"/g, '').trim());
        idCol = head.indexOf('ITST_ID'); col = Object.fromEntries(head.map((x, i) => [x, i]));
        if (idCol < 0 || !head.includes('TRSM_UTC_TIME') || !head.some((x) => x.endsWith('_PDSG_STAT_NM'))) throw new Error('신호 기록 CSV가 아니에요. T-Data 10382번 자료인지 확인해 주세요.');
        return;
      }
      lines++;
      let p = s; for (let c = 0; c < idCol; p++) { if (p >= e) return; if (b[p] === 44) c++; }
      let q = p; while (q < e && b[q] !== 44) q++;
      if (q - p > 12) return;
      let id = ''; for (let i = p; i < q; i++) if (b[i] !== 34) id += String.fromCharCode(b[i]);
      if (!want.has(id)) return;
      const v = text.decode(b.subarray(s, e)).split(','); onRow(id, (k) => (v[col[k]] || '').replace(/"/g, ''));
    };
    for (;;) {
      const { value, done: end } = await reader.read(); if (end) break;
      let b = value; done += value.length;
      if (rest.length) { b = new Uint8Array(rest.length + value.length); b.set(rest); b.set(value, rest.length); }
      let s = 0; for (let n; (n = b.indexOf(10, s)) >= 0; s = n + 1) line(b, s, n);
      rest = b.slice(s);
      if (done - told > 5e7) { told = done; onProgress(full ? done / full : 0); }
    }
    line(rest, 0, rest.length);
    return lines;
  }

  // ---------- 2. 하루치 기록을 "이 구간은 초록/빨강" 토막으로 줄이기 ----------
  // 결과: {date, sig: {"4216 WT": [[시작, 끝, 색(1 초록, 0 빨강), 끝에서 색이 바뀌었는지(1/0)], ...]}}
  async function digest(blob, ids, onProgress) {
    const seen = new Map(), days = new Map(), clash = {};
    const lines = await eachRow(blob, ids, (id, get) => {
      const t = Number(get('TRSM_UTC_TIME')) / 1000; if (!(t > 1e9)) return;
      const day = Math.floor((t + KST) / DAY); days.set(day, (days.get(day) || 0) + 1);
      for (const d of DIRS) {
        const s = get(d + '_PDSG_STAT_NM'), on = s === 'stop-And-Remain' ? 0 : s.endsWith('Movement-Allowed') ? 1 : -1;
        if (on < 0) continue;
        if (on) {
          const c = (clash[id + ' ' + d] ||= [0, 0]), n = DIRS.indexOf(d); c[0]++;
          if ([2, 6].some((x) => get(DIRS[(n + x) % 8] + '_STSG_STAT_NM').endsWith('Movement-Allowed'))) c[1]++;
        }
        const raw = get(d + '_PDSG_RMDR_CS'), left = raw === '' ? NaN : Number(raw) / 10, k = id + ' ' + d;
        if (!seen.has(k)) seen.set(k, []);
        seen.get(k).push([t, on, left >= 0 && left < 240 ? left : NaN]);
      }
    }, onProgress);
    if (!days.size) throw new Error('이 파일에는 찾는 교차로 기록이 없어요.');
    const day = [...days].sort((a, b) => b[1] - a[1])[0][0], mid = day * DAY - KST, sig = {};
    for (const [k, list] of seen) {
      const runs = []; let p;
      const close = (r) => { // 묶음이 끊긴 뒤는 마지막 몇 줄이 알려 준 "남은 시간"의 가운데 값까지만 믿습니다
        const ends = r.ends.slice(-5).sort((a, b) => a - b), e = ends[ends.length >> 1];
        if (ends.length >= 3 && ends[ends.length - 1] - ends[0] <= 2 && e >= r.b) { r.b = e; r.turn = 1; }
      };
      for (const [t0, on, left] of list.sort((a, b) => a[0] - b[0])) {
        const t = t0 - mid; if (t < 0 || t >= DAY) continue;
        if (p && t - p.b > 3) { close(p); p = null; }
        if (p && p.on !== on) { const m = (p.b + t) / 2; p.b = m; p.turn = 1; runs.push((p = { a: m, b: t, on, turn: 0, ends: [], from: 1 })); }
        else if (!p) runs.push((p = { a: t, b: t, on, turn: 0, ends: [], from: 0 }));
        p.b = t; if (left >= 0) p.ends.push(t + left);
      }
      if (p) close(p);
      sig[k] = runs.map((r) => [+r.a.toFixed(1), +r.b.toFixed(1), r.on, r.turn]);
    }
    return { date: new Date((mid + KST) * 1000).toISOString().slice(0, 10), lines, sig, clash };
  }

  // ---------- 3. 주기 찾기 ----------
  // 신호는 자정을 기준으로 정해진 주기로 돕니다. 시간대마다 바뀌는 주기를, 기록과 어긋나지 않는 가장 긴 구간으로 나눠 찾습니다.
  const CYCLES = Array.from({ length: 29 }, (_, i) => 60 + i * 5); // 60~200초
  const EDGE = 2; // 바뀌는 순간의 앞뒤 2초는 비교에서 뺍니다
  const CHUNK = 240; // 길게 이어진 기록은 4분씩 자릅니다. 그 안에서 주기가 바뀔 수 있기 때문입니다

  function fit(days, id) {
    const keys = [...new Set(days.flatMap((d) => Object.keys(d.sig)))].filter((k) => k.startsWith(id + ' ')).sort();
    // 묶음: 여러 날의 기록을 시각순으로 섞습니다. sec = [초, 신호 번호, 색]
    const blocks = [];
    days.forEach((d, dn) => {
      const all = keys.flatMap((k, n) => (d.sig[k] || []).map((r) => [...r, n])), cut = new Map();
      const block = (t) => { const c = Math.floor(t / CHUNK); if (!cut.has(c)) cut.set(c, { day: dn, from: Infinity, end: 0, sec: [], edges: [] }); return cut.get(c); };
      for (const [s, e, on, turn, n] of all) {
        for (let t = Math.ceil(s + EDGE); t <= e - EDGE; t++) { const b = block(t); b.sec.push([t, n, on]); b.from = Math.min(b.from, t); b.end = Math.max(b.end, t); }
        if (turn) { const b = block(e); b.edges.push([e, n, on ? 0 : 1]); b.from = Math.min(b.from, e); b.end = Math.max(b.end, e); } // 끝에서 바뀐 색: 1 = 초록이 켜짐
      }
      blocks.push(...cut.values());
    });
    blocks.sort((a, b) => a.from - b.from);
    const N = blocks.length, K = keys.length, PEN = 25, SKIP = 40;
    if (!N) return [];
    // i번째 묶음부터 주기 C로 이어 갑니다. 갑자기 크게 어긋나는 묶음(고장, 수동 조작, 하루만 다른 운영)은 벌점을 주고 건너뜁니다
    function walk(i, C, end, visit) {
      const seen = new Int32Array(C * K * 2); let bad = 0, total = 0, skips = 0, row = 0;
      for (let j = i; j < end; j++) {
        const sec = blocks[j].sec; let more = 0;
        for (let q = 0; q < sec.length; q++) { const x = ((sec[q][0] % C) * K + sec[q][1]) * 2, on = sec[q][2]; if (seen[x + on]++ < seen[x + 1 - on]) more++; }
        const skip = j > i && more > 15 + sec.length * .04;
        if (skip) {
          for (let q = 0; q < sec.length; q++) seen[((sec[q][0] % C) * K + sec[q][1]) * 2 + sec[q][2]]--;
          skips++; if (++row > 3) return;
        } else { bad += more; total += sec.length; row = 0; }
        if (bad > 60 + total * .01) return;
        if (visit(j, bad, skips, skip) === false) return;
      }
    }
    const best = [{ cost: 0 }];
    for (let j = 1; j <= N; j++) best[j] = { cost: Infinity };
    for (let i = 0; i < N; i++) {
      if (best[i].cost + SKIP < best[i + 1].cost) best[i + 1] = { cost: best[i].cost + SKIP, i, C: 0, bad: 0 }; // 어떤 주기로도 설명이 안 되는 묶음은 쓰지 않습니다
      for (const C of CYCLES) walk(i, C, N, (j, bad, skips, skip) => {
        const cost = best[i].cost + PEN + bad + skips * SKIP + C / 100; // 같은 값이면 짧은 주기
        if (!skip && cost < best[j + 1].cost) best[j + 1] = { cost, i, C, bad };
      });
    }
    const segs = []; for (let j = N; j > 0; j = best[j].i) segs.unshift({ ...best[j], j });
    const out = [];
    for (const s of segs) {
      if (!s.C) continue;
      const bl = [], C = s.C; walk(s.i, C, s.j, (j, _b, _s, skip) => { if (!skip) bl.push(blocks[j]); });
      if (bl.length < 2) continue;
      const sec = bl.flatMap((b) => b.sec);
      // 다른 주기로도 똑같이 설명되면 버립니다(배수는 같은 말이므로 괜찮습니다)
      const badness = (c) => { const m = new Map(); for (const [t, n, on] of sec) { const x = (t % c) * K + n, v = m.get(x) || [0, 0]; v[on]++; m.set(x, v); } let z = 0; for (const v of m.values()) z += Math.min(...v); return z; };
      const unsure = CYCLES.some((c) => c !== C && c % C && C % c && badness(c) <= s.bad + 8 + sec.length * .002);
      const plan = keys.map((k, n) => {
        const seen = new Array(C).fill(null).map(() => [0, 0]); for (const [t, m, on] of sec) if (m === n) seen[t % C][on]++;
        const color = seen.map((v) => (v[0] + v[1] === 0 ? null : v[1] > v[0] ? 1 : 0));
        // 바뀐 시각들을 주기에 접어 가운데 값을 구합니다
        const groups = [];
        for (const [t, m, on] of bl.flatMap((b) => b.edges)) if (m === n) {
          const p = mod(t, C), hit = groups.find((x) => x.on === on && Math.abs(mod(p - x.p + C / 2, C) - C / 2) <= 5);
          if (hit) hit.v.push(mod(p - hit.p + C / 2, C) - C / 2); else groups.push({ on, p, v: [0] });
        }
        const ev = groups.map((x) => { const v = x.v.sort((a, b) => a - b); return { on: x.on, at: mod(x.p + v[v.length >> 1], C), n: v.length }; })
          .filter((x) => { const b = color[Math.floor(mod(x.at - 3, C))], a = color[Math.floor(mod(x.at + 3, C))]; return (b === null || b !== x.on) && (a === null || a === x.on); })
          .sort((a, b) => a.at - b.at);
        // 어쩌다 튄 시각이 끼면 같은 색으로 바뀌는 시각이 잇달아 나옵니다. 기록이 많은 쪽만 남깁니다(맞는지는 아래에서 다시 확인)
        for (let i = 0; ev.length > 1 && i < ev.length;) { const j = (i + 1) % ev.length; if (ev[i].on === ev[j].on) { ev.splice(ev[i].n < ev[j].n ? i : j, 1); i = 0; } else i++; }
        if (!ev.length || ev.length % 2 || ev.some((x, i) => x.on === ev[(i + 1) % ev.length].on)) return null;
        const greens = ev.map((x, i) => (x.on ? [+x.at.toFixed(1), +mod(ev[(i + 1) % ev.length].at - x.at, C).toFixed(1)] : null)).filter(Boolean);
        // 만든 시간표가 본 색과 맞는지, 주기를 거의 다 봤는지 확인
        const cover = color.filter((x) => x !== null).length / C; let ok = 0, all = 0;
        for (const [t, m, on] of sec) if (m === n) { all++; if ((greens.some(([a, l]) => mod(t - a, C) < l) ? 1 : 0) === on) ok++; }
        return cover >= 0.8 && ok / all >= 0.98 ? { k, greens } : null;
      });
      if (unsure) continue;
      const days = new Set(bl.map((b) => b.day)).size;
      out.push({ from: Math.round(bl[0].from), to: Math.round(Math.max(...bl.map((b) => b.end))), cycle: C, days, seen: bl.map((b) => Math.round((b.from + b.end) / 2)), sig: Object.fromEntries(plan.filter(Boolean).map((p) => [p.k, p.greens])) });
    }
    return out;
  }

  // ---------- 4. 지금 색과 남은 시간 ----------
  function at(cycle, greens, t) {
    for (const [a, len] of greens) { const x = mod(t - a, cycle); if (x < len) return { on: 1, left: len - x, len }; }
    const left = Math.min(...greens.map(([a]) => mod(a - t, cycle))); return { on: 0, left, len: 0 };
  }
  // 시간표에서 찾기. far = 가장 가까운 기록까지 떨어진 분
  function lookup(plans, key, t) {
    let p, far = Infinity;
    for (const x of plans || []) if (t >= x.from && t < x.to && x.sig[key]) { const d = Math.min(...x.seen.map((s) => Math.abs(s - t))) / 60; if (d < far) { p = x; far = d; } }
    if (!p || far > 90) return null;
    return { ...at(p.cycle, p.sig[key], t), cycle: p.cycle, far, days: p.days };
  }
  // ---------- 5. 이웃 신호로 보증하기 ----------
  // 가까운 교차로들은 같은 계획표로 움직입니다. 이웃의 주기와 초록 시각이 잰 때와 똑같으면 이 신호도 그대로라고 보고, 하나라도 바뀌었으면 쓰지 않습니다
  const NEAR = 1800, STEP = 600;
  const planAt = (plans, t) => (plans || []).find((x) => t >= x.from && t < x.to && x.seen.some((s) => Math.abs(s - t) <= NEAR));
  function same(a, b) {
    if (a === b) return true; if (a.cycle !== b.cycle) return false; let n = 0;
    for (const k in a.sig) { const g = a.sig[k], h = b.sig[k]; if (!h) continue; n++; if (g.length !== h.length || g.some((x, i) => { const d = mod(x[0] - h[i][0], a.cycle); return Math.min(d, a.cycle - d) > 2.5; })) return false; }
    return n > 0;
  }
  // 이웃은 세 곳까지 보고, 그 시각 기록이 있는 두 곳 이상이 모두 같아야 합니다
  // near = 가까운 순서의 이웃 시간표들. true = 그대로, false = 바뀜, null = 알 수 없음
  function vouch(near, cycle, t0, t) {
    const refs = []; for (const p of near) { const x = planAt(p, t0); if (x && x.cycle === cycle) refs.push([p, x]); if (refs.length === 3) break; }
    if (refs.length < 2) return null; const dir = Math.sign(t - t0) * STEP; let sure = true;
    for (let i = 1; dir; i++) { let u = t0 + dir * i, end = false; if (dir > 0 ? u >= t : u <= t) { u = t; end = true; } let yes = 0; for (const [p, x] of refs) { const y = planAt(p, u); if (y && !same(x, y)) return false; if (y) yes++; } if (end) { if (yes < 2) sure = null; break; } }
    return sure;
  }
  // 누른 시각들 → 주기. 한 주기에 초록불이 두 번 켜지는 신호는 간격이 번갈아 나오므로 두 간격을 더합니다
  const sec = (s) => (s + KST) % DAY;
  // hint = 가까운 교차로들이 그 시각에 도는 주기, cut = 눌렀다가 취소한 시각. 취소하고 다시 누르면 그 사이 초록을 하나 건너뛴 것입니다
  function learn(taps, hint = [], cut = []) {
    const dayOf = (ms) => Math.floor((ms / 1000 + KST) / DAY), end = taps.length && dayOf(taps[taps.length - 1][0]); // 신호는 자정에 다시 맞춰지므로 자정 전 것은 섞지 않습니다
    const own = taps.filter((x) => dayOf(x[0]) === end).map(([ms, on]) => [ms / 1000, on]), G = own.filter((x) => x[1]).map((x) => x[0]), R = own.filter((x) => !x[1]).map((x) => x[0]);
    if (G.length < 2) return null;
    const off = (on) => cut.filter((x) => x[1] === on).map((x) => x[0] / 1000), offG = off(1), offR = off(0), gaps = G.slice(1).map((g, i) => g - G[i]);
    const skipped = gaps.map((gap, i) => { // 초록과 초록 사이에 몇 주기가 지났나
      if (hint.some((c) => Math.abs(c - gap) <= 3.5)) return 1; // 이웃의 주기와 같으면 건너뛴 것이 아니라 한 주기입니다
      for (const k of [2, 3]) {
        const at = (n) => G[i] + gap * n / k, red = R.find((r) => r > G[i] && r < G[i + 1]);
        if (Array.from({ length: k - 1 }, (_, n) => at(n + 1)).every((x) => offG.some((c) => Math.abs(c - x) <= 6))) return k;
        if (red && offR.some((c) => c > G[i] && Math.abs(red - c - gap * (k - 1) / k) <= 6)) return k;
      }
      return 1;
    });
    const low = Math.min(...gaps), whole = gaps.map((g) => Math.round(g / low)), even = gaps.every((g, i) => Math.abs(g - whole[i] * low) <= 3 * whole[i]);
    const mid = (v) => { v.sort((a, b) => a - b); const h = v.length >> 1; return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
    function solve(laps) {
      const I = [0]; for (const n of laps) I.push(I[I.length - 1] + n);
      const one = gaps.map((g, i) => g / laps[i]), step = one.length > 1 && Math.abs(one[0] - one[1]) > 6 ? 2 : 1; // 한 주기에 초록불이 두 번 켜지는 신호는 간격이 번갈아 나옵니다
      let j = I.length - 1; while (j && I[j] % step) j--; if (!j) return null;
      const n = I[j] / step; let cycle = (G[j] - G[0]) / n; if (cycle < 25 || cycle > 205) return null; // 이 동네 기록의 주기는 60~200초입니다
      const five = Math.round(cycle / 5) * 5, near = [...new Set(hint)].filter((c) => Math.abs(c - cycle) <= 3.5 / n);
      const to = Math.abs(five - cycle) <= 1.5 ? five : near.length === 1 ? near[0] : 0; // 주기는 모두 5초 단위입니다. 2초쯤 어긋나게 눌렀으면 이웃의 주기로 정합니다
      if (to) cycle = to; const greens = [];
      for (let c = 0; c < step; c++) {
        const mine = G.filter((_, i) => I[i] % step === c); if (!mine.length) return null; const base = mod(sec(mine[0]), cycle);
        const len = mine.map((g) => { const r = R.find((x) => x > g); return r && !G.some((x) => x > g && x < r) ? mod(r - g, cycle) : 0; }).filter((x) => x > 0);
        if (!len.length) return null;
        greens.push([base + mid(mine.map((g) => mod(sec(g) - base + cycle / 2, cycle) - cycle / 2)), mid(len)]);
      }
      return { cycle, greens, exact: !!to, sure: G.length > 2, laps: n };
    }
    const out = solve(skipped) || (even && solve(whole)); if (out) return out;
    for (const k of [2, 3]) if (gaps.length === 1 && hint.some((c) => Math.abs(c - gaps[0] / k) <= 3)) return solve([k]);
    return null;
  }
  root.Signal = { digest, eachRow, fit, at, learn, lookup, vouch, planAt, mod, DAY };
})(typeof self !== 'undefined' ? self : globalThis);
