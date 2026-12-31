// 큰 ZIP을 작은 파일로 줄이는 페이지(파일 하나짜리)를 만듭니다: node tools/reducer.mjs → 자료줄이기.html
// Claude 링크로 열면 결과를 페이지 DB(parts)에 나눠 저장하고, 그냥 열면 작은 파일로 내려받습니다.
import { readFileSync, writeFileSync } from 'node:fs';
const at = (f) => new URL('../' + f, import.meta.url), engine = readFileSync(at('engine.js'), 'utf8').replace(/<\/script/gi, '<\\/script'), ids = JSON.parse(readFileSync(at('data/places.json'))).cross.map((c) => c[0]);
writeFileSync(at('자료줄이기.html'), `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>신호 자료 줄이기</title>
<meta name="claude:search" content="서울시 T-Data 신호 기록 ZIP을 고르면 영등포구 신호만 뽑아 작게 줄여 저장하는 도구 페이지. 흰 바탕에 파일 고르기 버튼과 진행 막대, 날짜별 결과 목록이 있다. 신호 데이터 추출기, ZIP 변환기.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#161616);--ink:light-dark(#161616,#f2f1ee)}:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.6 "Apple SD Gothic Neo","Malgun Gothic",sans-serif}main{max-width:620px;margin:0 auto;padding:40px 20px}h1{font-size:30px;line-height:1.2;margin:0 0 12px}
label,button{display:inline-block;position:relative;min-height:48px;padding:10px 20px;border:0;border-radius:8px;background:var(--ink);color:var(--bg);font:inherit;font-weight:600;cursor:pointer}label:focus-within,button:focus-visible{outline:3px solid #1766d1;outline-offset:2px}
input{position:absolute;inset:0;width:100%;opacity:0;cursor:pointer}progress{width:100%;height:14px;margin:16px 0}ul{padding-left:20px}li{padding:4px 0;overflow-wrap:anywhere}[hidden]{display:none!important}label.off{opacity:.4;pointer-events:none}
</style></head><body><main>
<h1>신호 자료 줄이기</h1>
<p>T-Data에서 받은 ZIP을 고르면 영등포구 신호만 뽑습니다. ZIP 원본은 이 PC 밖으로 나가지 않습니다. 여러 날짜를 한 번에 골라도 됩니다. 끝날 때까지 이 화면을 닫지 마세요.</p>
<label id="pick">ZIP 고르기<input type="file" id="zip" accept=".zip" multiple></label>
<progress id="bar" max="1" value="0" hidden></progress><p id="now" role="status"></p><ul id="log"></ul><button id="save" hidden>작은 파일 저장</button>
</main><script id="engine">${engine}</script><script>
{
const IDS = ${JSON.stringify(ids)}, $ = (id) => document.getElementById(id), days = new Map(), nap = (ms) => new Promise((r) => setTimeout(r, ms));
const show = (p) => { $('bar').value = p; };
const inWorker = (f) => new Promise((ok, no) => { // 막힌 환경에서는 바로 또는 조금 뒤에 오류가 납니다
  const src = $('engine').textContent + '\\nonmessage = async ({ data }) => { try { postMessage({ day: await Signal.digest(data[0], data[1], (p) => postMessage({ p })) }); } catch (e) { postMessage({ error: e.message }); } };';
  const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))), quit = (e) => { w.terminate(); no(e); };
  w.onerror = () => quit(Object.assign(new Error('worker'), { blocked: true }));
  w.onmessage = ({ data }) => { if (data.p !== undefined) return show(data.p); if (data.error) return quit(new Error(data.error)); w.terminate(); ok(data.day); };
  w.postMessage([f, IDS]);
});
let blocked = false;
async function read(f) {
  if (!blocked) try { return await inWorker(f); } catch (e) { if (!e.blocked && !/Worker|SecurityError/.test(e.name + e.message)) throw e; blocked = true; }
  await nap(50); return Signal.digest(f, IDS, show); // 별도 작업 공간이 막히면 이 화면에서 직접 읽습니다
}
const zip = async (v) => new Uint8Array(await new Response(new Blob([JSON.stringify(v)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const use = (k) => Promise.resolve().then(() => self.claude?.use?.(k) ?? null).catch(() => null); use('db');
async function send(db, d) { // 6만 자씩 나눠 저장하고, 모두 끝난 뒤 완료 표시를 남깁니다
  const b = await zip(d); let s = ''; for (let i = 0; i < b.length; i += 8190) s += btoa(String.fromCharCode(...b.subarray(i, i + 8190)));
  const n = Math.ceil(s.length / 60000);
  const put = async (k, v) => { for (let t = 0; ; t++) try { return await db.doc(k).set(v); } catch (e) { if (t > 3) throw new Error('저장하지 못했어요. ' + (e?.message || '')); await nap(800 * 2 ** t); } };
  for (let i = 0; i < n; i++) { await put('parts/' + d.date + '-' + String(i).padStart(3, '0'), { date: d.date, i, n, text: s.slice(i * 60000, (i + 1) * 60000) }); show((i + 1) / n); }
  await put('done/' + d.date, { date: d.date, n, size: s.length, signals: Object.keys(d.sig).length });
}
const log = (t) => { const li = document.createElement('li'); li.textContent = t; $('log').append(li); };
$('zip').onchange = async (e) => {
  const files = [...e.target.files]; if (!files.length) return; $('pick').classList.add('off'); $('bar').hidden = false; $('save').hidden = true; $('now').textContent = '준비하는 중';
  let db, good = 0, local = 0;
  for (const [i, f] of files.entries()) {
    const head = (i + 1) + '/' + files.length + ' ' + f.name; show(0); $('now').textContent = head + ' 읽는 중';
    try {
      const d = await read(f); let kept = false; db ??= await Promise.race([use('db'), nap(self.claude ? 60000 : 0).then(() => null)]);
      if (db) { show(0); $('now').textContent = head + ' 저장하는 중'; try { await send(db, d); kept = true; } catch (x) { log(d.date + ' ' + x.message); } }
      if (kept) good++; else { days.set(d.date, d); local++; }
      log(d.date + ' 완료: 신호 ' + Object.keys(d.sig).length + '개' + (kept ? ', 저장함' : ''));
    } catch (x) { log(f.name + ' 실패: ' + x.message); }
  }
  $('pick').classList.remove('off'); $('bar').hidden = true; e.target.value = ''; $('save').hidden = !days.size;
  $('now').textContent = local ? '아래 버튼으로 작은 파일을 저장해 Claude 대화에 올려 주세요.' : good ? good + '일치를 모두 저장했어요. Claude 대화로 돌아가 "넣었어"라고 알려 주세요.' : '넣은 자료가 없어요. 위 내용을 Claude에게 알려 주세요.';
};
$('save').onclick = async () => {
  const list = [...days.values()].sort((a, b) => a.date < b.date ? -1 : 1), name = 'ydp-signal-' + list.map((d) => d.date.slice(5).replace('-', '')).join('-'), dl = await use('downloads');
  if (dl) { try { await dl.save({ filename: name + '.json', data: JSON.stringify(list) }); } catch (e) { $('now').textContent = '파일을 저장하지 못했어요. 다시 눌러 주세요. (' + (e?.code || '') + ')'; } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await zip(list)])); a.download = name + '.json.gz'; document.body.append(a); a.click(); a.remove();
};
}
</script></body></html>
`);
