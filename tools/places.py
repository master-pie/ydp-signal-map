# 서울시 원본 세 개에서 영등포구(경계에서 60m 밖까지)의 교차로와 보행등 횡단보도를 골라 data/places.json을 만듭니다.
# 사용법: python3 tools/places.py 구경계.geojson 교차로MAP.csv 횡단보도정보.csv 횡단보도도형.zip
#   교차로MAP.csv    T-Data 10144 v2xCrossroadMapInformation.csv
#   횡단보도정보.csv  서울 열린데이터광장 OA-22906 서울시 자치구 횡단보도 정보.csv
#   횡단보도도형.zip  서울 열린데이터광장 OA-15554 횡단보도 위치 및 부착대 정보.zip (안에 든 A004 도형을 씀)
import csv, io, json, math, struct, sys, zipfile
from pathlib import Path

LON, LAT = 88300, 111200  # 이 위도에서 1도의 길이(m)

def boundary(path):
    f = next(f for f in json.load(open(path, encoding='utf8'))['features'] if f['properties'].get('name') == '영등포구')
    g = f['geometry']; polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
    edges = [(a, b) for p in polys for a, b in zip(p[0], p[0][1:] + p[0][:1])]
    def inside(la, lo):
        hit, near, px, py = False, 1e9, lo * LON, la * LAT
        for a, b in edges:
            if (a[1] > la) != (b[1] > la) and lo < (b[0] - a[0]) * (la - a[1]) / (b[1] - a[1]) + a[0]: hit = not hit
            ax, ay, dx, dy = a[0] * LON, a[1] * LAT, (b[0] - a[0]) * LON, (b[1] - a[1]) * LAT
            u = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) if dx or dy else 0
            near = min(near, math.hypot(ax + u * dx - px, ay + u * dy - py))
        return hit or near < 60  # 경계 도로의 건너편까지
    return inside

def heading(ring):
    """횡단보도 도형을 감싸는 가장 작은 직사각형의 긴 쪽 [방향(0~179도, 북쪽이 0), 길이(m)]. 정사각형에 가까우면 알 수 없으므로 None"""
    best = None
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        L = math.hypot(x2 - x1, y2 - y1)
        if L < .3: continue
        ux, uy = (x2 - x1) / L, (y2 - y1) / L
        a = [x * ux + y * uy for x, y in ring]; b = [y * ux - x * uy for x, y in ring]
        w, h = max(a) - min(a), max(b) - min(b)
        if best is None or w * h < best[0]: best = (w * h, w, h, ux, uy)
    if not best: return None
    _, w, h, ux, uy = best
    if max(w, h) < 1.25 * min(w, h): return None
    if h > w: ux, uy = -uy, ux
    return round(math.degrees(math.atan2(ux, uy))) % 180, round(max(w, h))

def shapes(path, want):
    """관리번호 → [방향, 길이]. 같은 번호의 도형이 여럿이고 방향이 서로 다르면 뺍니다. 길이는 도형이 하나일 때만 씁니다"""
    outer = zipfile.ZipFile(path); name = next(n for n in outer.namelist() if n.startswith('A004') and n.endswith('.zip'))
    z = zipfile.ZipFile(io.BytesIO(outer.read(name))); shp, dbf = (z.read(next(n for n in z.namelist() if n.lower().endswith(e))) for e in ('.shp', '.dbf'))
    n, head, size = struct.unpack('<IHH', dbf[4:12]); o, out = 100, {}
    for i in range(n):
        length = struct.unpack('>i', shp[o + 4:o + 8])[0] * 2; r = shp[o + 8:o + 8 + length]; o += 8 + length
        key = dbf[head + i * size + 1:head + i * size + 14].decode('ascii', 'ignore').strip()
        if key not in want or struct.unpack('<i', r[:4])[0] != 5: continue
        parts, points = struct.unpack('<2i', r[36:44]); end = struct.unpack('<i', r[48:52])[0] if parts > 1 else points
        at = 44 + 4 * parts; out.setdefault(key, []).append(heading([struct.unpack('<2d', r[at + 16 * j:at + 16 * j + 16]) for j in range(end)]))
    good = {}
    for k, v in out.items():
        v = [x for x in v if x is not None]
        if v and all(min((x[0] - v[0][0]) % 180, (v[0][0] - x[0]) % 180) <= 15 for x in v): good[k] = [v[0][0], v[0][1] if len(out[k]) == 1 else None]
    return good

def main(gu, cross_csv, walk_csv, shape_zip):
    inside = boundary(gu)
    cross = []
    for r in csv.DictReader(open(cross_csv, encoding='utf-8-sig')):
        try: la, lo = float(r['MAP_CTPT_INT_LAT']), float(r['MAP_CTPT_INT_LOT'])
        except ValueError: continue
        if inside(la, lo): cross.append([r['ITST_ID'], r['ITST_NM'].strip(), round(la, 6), round(lo, 6)])
    rows, empty = {}, 0
    for r in csv.DictReader(open(walk_csv, encoding='cp949')):
        if r['보행등유무'] != 'Y': continue
        try: la, lo = float(r['위도']), float(r['경도'])
        except ValueError: empty += 1; continue  # 원본에 좌표가 빈 행이 있습니다
        if inside(la, lo): rows.setdefault((round(la, 5), round(lo, 5)), r['횡단보도관리번호'])
    dirs = shapes(shape_zip, set(rows.values()))
    walk = [[la, lo] + (dirs[k] if k in dirs else []) for (la, lo), k in rows.items()]
    cross.sort(key=lambda c: int(c[0])); walk.sort()
    out = Path(__file__).parent.parent / 'data' / 'places.json'
    out.write_text(json.dumps({'cross': cross, 'walk': walk}, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    print('교차로', len(cross), '횡단보도', len(walk), '방향 있음', sum(len(w) > 2 for w in walk), '| 서울 전체에서 좌표가 빈 보행등 행', empty)

main(*sys.argv[1:5])
