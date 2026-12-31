// 페이지 DB에서 받은 조각들(한 줄에 하나, {id, data:{date,i,n,text}})을 하루치 요약 파일로 합칩니다: node tools/join.mjs 조각파일... 저장폴더
import { readFileSync, writeFileSync } from 'node:fs'; import { gunzipSync } from 'node:zlib';
const files = process.argv.slice(2, -1), dir = process.argv.at(-1), by = {};
for (const f of files) for (const l of readFileSync(f, 'utf8').split('\n')) { if (l[0] !== '{') continue; const d = JSON.parse(l).data; if (d?.text) (by[d.date] ||= { n: d.n, p: [] }).p[d.i] = d.text; }
for (const [date, { n, p }] of Object.entries(by)) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) continue;
  if (p.filter(Boolean).length < n) { console.log(date, '조각 부족', p.filter(Boolean).length, '/', n); continue; }
  const v = JSON.parse(gunzipSync(Buffer.from(p.slice(0, n).join(''), 'base64')));
  writeFileSync(`${dir}/ydp_${date.replaceAll('-', '')}.json`, JSON.stringify(v)); console.log(date, '신호', Object.keys(v.sig).length);
}
