# 카가와 우동 원정 2026 ✈🍜

2026/12/19(토)~20(일) 카가와 1박 2일 여행 계획 사이트입니다.
비행기 탑승권 모양의 입장 화면에서 탑승 코드(암호)를 넣어야 내용이 열립니다.

## 구조

| 경로 | 내용 |
|---|---|
| `index.html` | 페이지 뼈대 (탑승권 화면 + 본문 틀) |
| `assets/css/style.css` | 디자인 |
| `assets/js/app.js` | 시작: 암호 확인 → 사이트 열기 |
| `assets/js/gate.js` | 탑승권 애니메이션 (발권 → 도장 → 절취 → 이륙) |
| `assets/js/site.js` | 본문 (히어로, 타임라인, 물때, 체크리스트, 팁) |
| `assets/js/map.js` | Leaflet 지도와 스크롤 연동 |
| `assets/map-style.json` | 단순화한 지도 스타일 (OpenFreeMap positron 기반) |
| `assets/js/crypto.js` | 브라우저 쪽 복호화 |
| `data/trip.enc` | **암호화된 일정 데이터** (공개 레포에 올라가는 건 이것뿐) |
| `tools/crypt.mjs` | 암호화/복호화 도구 |
| `tools/routes.py` | 도로 경로 계산 (OSRM) |
| `tools/map_style.py` | 지도 스타일 생성: 자잘한 요소 제거, 색 맞춤, 한국어 지명 |
| `private/` | 평문 일정 (`trip.json`, `routes.json`) — **git에 올리지 않음** |

## 일정 수정하는 법

```bash
# 1) 암호화된 데이터를 풀어서 private/ 에 평문 생성
TRIP_PASSWORD=탑승코드 node tools/crypt.mjs decrypt

# 2) private/trip.json 수정 (장소는 places, 일정은 days[].stops)
#    장소나 순서가 바뀌었으면 경로 다시 계산
python3 tools/routes.py

# 3) 다시 암호화 → data/trip.enc 만 커밋
TRIP_PASSWORD=탑승코드 node tools/crypt.mjs encrypt
```

- `meta.updated` 날짜와 `changelog`에 한 줄 추가하면 사이트에 변경 이력으로 표시됩니다.
- 영업시간(`hours`)·휴무(`closed`)를 넣어두면 도착 시간이 영업시간 밖이거나 휴무일일 때 카드에 경고가 뜹니다.
- 암호를 바꿀 때만 `encrypt --new-salt` 를 씁니다. (같은 암호면 "이 기기 기억하기"가 그대로 유지됨)

## 테스트용 주소 옵션

- `?now=2026-12-19T12:55` — 그 시각인 것처럼 "지금 / 다음" 표시
- `?lock` — 기억된 키를 무시하고 탑승권 화면부터
