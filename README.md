# 영등포구 신호 지도

걸으면서 가까운 횡단보도의 신호 색과 남은 초를 보는 웹 지도입니다. 실시간 값이 아니라 서울시가 공개한 지난 기록의 주기로 계산한 예측값이며, 기록이 없는 신호는 직접 잴 수 있습니다. **건널 때는 반드시 실제 신호를 확인하세요.**

## 구성

- `index.html`, `style.css`, `app.js` 지도, 신호판, 내 위치, 직접 재기, 현장 확인
- `engine.js` 큰 ZIP 읽기, 주기 찾기, 남은 초 계산
- `data/walks.json` 횡단보도와 연결된 신호, `data/plans.json` 신호별 시간표
- `data/links.json` 사람이 직접 정한 연결(자동 연결보다 먼저 씀). 현장 확인 전
- `자료줄이기.html` T-Data ZIP에서 영등포구 신호만 뽑아 작은 파일로 만드는 페이지

내 기록은 브라우저에만 저장되고 어디로도 보내지 않습니다.

시간표는 평일, 토요일, 일요일·공휴일로 나눕니다. 토요일과 일요일의 시간표가 다른 교차로가 많아 섞지 않습니다. 공휴일이 일요일과 같다는 것은 가정입니다.

## 자료 갱신

1. T-Data 10382번 ZIP을 `자료줄이기.html`로 줄입니다.
2. `node tools/build.mjs 줄인파일.json.gz ...`를 실행하면 시간표와 연결이 다시 만들어집니다.

컴퓨터에서 보기: `python3 -m http.server 8123` 실행 후 `http://localhost:8123`

교차로와 횡단보도 위치를 새로 받으려면 아래 출처의 원본 세 개를 내려받아 `tools/places.py`를 먼저 실행하세요. 사용법은 파일 맨 위에 있습니다.

## 출처

- 신호 기록: 서울특별시 T-Data [10382](https://t-data.seoul.go.kr/dataprovide/trafficdataviewfile.do?data_id=10382), CC BY
- 교차로 이름과 위치: 서울특별시 T-Data [10144](https://t-data.seoul.go.kr/dataprovide/trafficdataviewfile.do?data_id=10144), CC BY
- 횡단보도 위치: 서울 열린데이터광장 [OA-22906](https://data.seoul.go.kr/dataList/OA-22906/F/1/datasetView.do), 이용허락범위 제한 없음
- 횡단보도 방향: 서울 열린데이터광장 [OA-15554](https://data.seoul.go.kr/dataList/OA-15554/F/1/datasetView.do), 이용허락범위 제한 없음. 도형의 긴 쪽 방향을 계산했습니다.
- 영등포구 안의 자료를 고를 때만 쓴 구 경계: [seoul-maps](https://github.com/southkorea/seoul-maps)
- 배경 지도: © OpenStreetMap 기여자. 지도 라이브러리: Leaflet(BSD-2-Clause, `vendor/leaflet-LICENSE`)

위 자료를 영등포구만 골라 줄이고, 신호 주기와 횡단보도 연결은 계산해서 만들었습니다.
