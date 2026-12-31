# 영등포구 안의 교차로와 보행등 횡단보도를 고릅니다.
# 사용법: python3 tools/places.py 구경계.geojson 교차로MAP.json 횡단보도.json
import json,sys,math
gu,cross,cw=[json.load(open(p)) for p in sys.argv[1:4]]
g=[f for f in gu['features'] if f['properties'].get('name')=='영등포구'][0]['geometry']
polys=[g['coordinates']] if g['type']=='Polygon' else g['coordinates']
def xy(lo,la): return (lo*88300,la*111200)
def inside(la,lo):
    c=False; near=1e9; p=xy(lo,la)
    for P in polys:
        R=P[0]
        for i in range(len(R)):
            (x1,y1),(x2,y2)=R[i][:2],R[i-1][:2]
            if (y1>la)!=(y2>la) and lo<(x2-x1)*(la-y1)/(y2-y1)+x1: c=not c
            a,b=xy(x1,y1),xy(x2,y2); d=(b[0]-a[0],b[1]-a[1]); L=d[0]**2+d[1]**2
            u=max(0,min(1,((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1])/L)) if L else 0
            near=min(near,math.hypot(a[0]+u*d[0]-p[0],a[1]+u*d[1]-p[1]))
    return c or near<60   # 경계 도로의 건너편까지
I=[[x['itstId'],x['itstNm'],round(x['mapCtptIntLat'],6),round(x['mapCtptIntLot'],6)] for x in cross if x['mapCtptIntLat'] and inside(x['mapCtptIntLat'],x['mapCtptIntLot'])]
C=[[x[1],x[0]]+x[2:] for x in cw if inside(x[1],x[0])]
json.dump({'cross':I,'walk':C},open('data/places.json','w'),ensure_ascii=False,separators=(',',':'))
print('교차로',len(I),'횡단보도',len(C))
