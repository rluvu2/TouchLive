# CLAUDE.md — 터치! 실시간 내기 (Touch Live)

이 저장소에서 작업하는 Claude Code를 위한 작업 규칙이다.

- **상세 명세(SSOT): [docs/TOUCH_LIVE_SPEC.md](docs/TOUCH_LIVE_SPEC.md)** — 기능·수치·문구의 원본이다. 작업 전에 해당 섹션을 먼저 읽는다(스프린트별로 읽을 곳은 2장 체크리스트에 적어 두었다).
- **명세는 아직 지하철 기준이다.** Phase 1 종목을 '서울 주요 121장소'로 바꾸고 지하철을 Phase 2로 옮긴 결정(해석 결정 #9)이 명세에 반영되기 전까지, Phase 범위·데이터·파일 구성은 이 파일을 따른다. 명세의 나머지(비주얼·터치·룰렛·발표)는 '역'을 '장소'로 바꿔 읽는다.
- 이 파일에는 명세 요약, 모든 작업에 적용되는 규칙, 명세의 모순·누락을 어떻게 해석했는지(11장 해석 결정)를 담는다.
- 명세와 이 파일이 다르면 11장에 적힌 항목은 이 파일을 따르고, 그 밖의 것은 명세를 따른 뒤 이 파일을 고친다. 수치나 규칙을 바꾸는 요청은 명세부터 고친다.

## 1. 한눈에

- **무엇**: 스마트폰 한 대를 테이블에 두고 여럿이 동시에 손가락을 올려, 조작할 수 없는 대한민국 실시간 공공데이터 수치로 승부를 가리는 파티 내기 웹게임. 꼴찌가 내기에 당첨된다.
- **Phase 1 종목 — 서울 핫플 실시간 인구 내기(`hotspot`)**: 서울시가 실시간 인구를 공개하는 주요 121장소(관광특구·고궁·인구밀집지역·발달상권·공원) 가운데 한 구역을 확대해 보여 주고, 각자 장소를 찍어 지금 그곳의 실시간 인구로 승부한다.
- **핵심 가치**: 결과는 앱이 아니라 공공데이터가 정한다. 그래서 판정은 결정론적이고 설명 가능해야 한다.
- **톤**: "서울 실시간 관제센터 HUD"(승강장 LED 전광판 + 교통 관제 레이더). 흔한 다크 네온이나 단색 원 터치 이펙트(Chwazi류)는 쓰지 않는다.
- **저장소 · 배포**: https://github.com/rluvu2/TouchLive (기본 브랜치 `main`). GitHub Pages(소스: GitHub Actions — 9장 배포 워크플로)로 서브경로 `https://rluvu2.github.io/TouchLive/`에 배포된다(명세의 슬러그 `/touch-live` 대신 저장소 이름을 따른다). 메인(허브)은 `…/TouchLive/`, 게임은 게임마다 따로 `…/TouchLive/hotspot/`이다(해석 결정 #16).

| Phase | 프론트엔드 | 호스팅 / 백엔드 | 데이터 | 산출물 |
|---|---|---|---|---|
| **1 (현재)** | HTML5 · CSS3 · Vanilla JS(ESM), 빌드 없음 | GitHub Pages(Actions 배포) | Actions가 수집해 배포본에만 넣는 `public/data/*.json`(커밋하지 않음 · 서울시 실시간 도시데이터의 인구) | 허브 + 서울 핫플 실시간 인구 내기 |
| 2 | Vanilla JS + 게임별 렌더러 | + GCP Cloud Functions 프록시 | 온디맨드 실시간 API + 캐시 | 지하철 인구 내기(구 Phase 1) · CCTV · 따릉이 · 유가 · 기상 카트리지 |
| 3 | Next.js(App Router) + TS + Tailwind | + GCP Functions LLM 에이전트 | LLM이 검증된 API 레지스트리에서 선택 | 자연어 → 즉석 내기 게임 |

## 2. 진행 현황과 작업 방식

현재: **Phase 1(서울 핫플) 1차 구현 완료** — 사용자 요청("모든 화면이 클릭될 수 있도록")으로 1.1~1.5를 한 번에 만들었다(2026-11-30). 이어서 화면 꺼짐 방지, 폰 전용 Chwazi식 입력(해석 결정 #13), 늘 가로인 무대(#15), 확대한 화면 안 전부 선택(#11), 둘러앉아 보는 글씨 크기(#17), 게임별 주소(#16)를 더했고(2026-12-01), 룰 문구를 세 명제로 정리했다(#19, 2026-12-02). 실데이터 121곳 수집, 단위 테스트 43개, 헤드리스 Edge(터치 에뮬레이션, 세로 390×844 · 가로 844×390 · 667×375) 전체 흐름 점검까지 통과했다. 실시간 데이터는 커밋하지 않고 Actions가 Pages 배포본에만 넣는다(해석 결정 #18). 자동 갱신은 GAS 트리거가 15분마다 deploy 워크플로를 부른다(해석 결정 #20 — GitHub 예약 실행은 거의 돌지 않아 뺐다). 남은 것: 실기기 확인(1.4), 데이터 이용 조건 확인(1.2), 서울시 API 장애 때 실행 처리·갱신 간격(12장 #5 · #6). 스프린트를 마치면 이 줄과 아래 체크박스를 갱신한다(명세를 고친 뒤에는 명세 §9 체크박스도).

- [x] **1.1 뼈대 & 관제센터 허브** — 읽을 곳: 명세 §3, §5.1 / 이 파일 4장(폴더 구조)
  `index.html`, `play.html`, `src/styles/control-room.css`, `src/pages/hub.js`. 라이브 티커, 종목 카드 그리드(PLAY NOW 서울 핫플 · COMING SOON 지하철·CCTV·따릉이·주유소·기상청 · PHASE 3 LABS), 출처 푸터.
  완료 기준: 로컬 서버에서 허브가 뜨고 `[PLAY NOW]`가 게임 주소 `./hotspot/`으로 이동한다. 데이터 JSON이 아직 없으면 티커는 에러 없이 대기 상태를, 샘플 데이터면 `SAMPLE`을 보인다(해석 결정 #14).
- [ ] **1.2 장소 지도 데이터 + 실시간 파이프라인** — 읽을 곳: 명세 §4, §5.5(동점 방지) / 이 파일 9장 / 선행: GitHub 원격 저장소(`rluvu2/TouchLive`, 연결 완료), 서울열린데이터광장 일반 인증키(샘플 키로는 한 장소만 온다)
  `scripts/build_place_geo.mjs`(목록 xlsx + 영역 zip → `public/assets/seoul_places.geo.json`), `scripts/fetch_place_data.mjs`(→ `public/data/places_live.json` · `meta.json`), `scripts/pull_site_data.mjs`(배포된 데이터 받기), `.github/workflows/deploy.yml`(사이트 배포 + 데이터 갱신), 개발용 샘플 JSON. 원본 두 파일을 `data-src/`로 옮긴다.
  완료 기준: 키 없이 샘플로 개발할 수 있고, 키가 있으면 121곳을 받아 검증한 JSON이 생성된다(응답 장소 코드 = 요청 코드). 수집이 실패하면 기존 JSON이 그대로 남는다. 실제 키로 일일 호출 한도를 확인했다.
  상태: 스크립트·샘플·실데이터 수집(121/121곳, 약 2초)·배포 워크플로 완료. 데이터는 커밋하지 않고 배포본에만 넣는다 — push 실행이 직전 데이터를 받고 121곳을 새로 받아 약 1분 만에 배포하는 것을 확인했다(2026-12-01, 해석 결정 #18). 자동 갱신은 GAS 트리거(#20). 일일 호출 한도: 공식 안내상 하루 한도는 실시간 지하철 API(1,000건)에만 있고 실시간 도시데이터에는 없다 — 실제로 하루 1,000회를 넘겨도 정상이었다(2026-12-01). 남음: 데이터셋 이용 조건.
- [x] **1.3 지도 확대 렌더러 & 더블 랜덤 룰렛** — 읽을 곳: 명세 §5.2(줌 연출의 개념), §5.3 / 해석 결정 #10~#12
  `src/renderers/svgMapCropRenderer.js`, `src/engine/rouletteEngine.js`(구역 추첨 포함).
  완료 기준: 서울 전체 지도 0.8초 → 추첨 구역으로 줌인, 1.5초 슬롯(구역 + 룰), 다시 뽑기 판당 1회. 확대한 화면에 들어오는 장소 수가 판마다 8~20곳 사이에서 랜덤으로 바뀌고, 화면에 보이는 장소는 모두 고를 수 있다. 붙어 있는 장소도 마커가 겹치지 않아 손가락으로 구분해 찍을 수 있다.
- [ ] **1.4 멀티터치 락온 엔진** — 읽을 곳: 명세 §3(터치 이펙트), §5.4 / 이 파일 7장
  `src/engine/touchController.js` + 렌더러 계층의 조준선·말풍선·게이지(해석 결정 #7).
  완료 기준: 모두가 손가락을 올린 채 2.5초 버티면 락온(2명 이상, 하나라도 떼거나 더하면 처음부터), 화면 어디를 눌러도 가장 가까운 빈 장소로 자석 스냅, 60px 말풍선, PC `Shift+클릭` 디버그 핀(해석 결정 #13)이 동작하고, 실기기(iOS Safari · Android Chrome)에서 스크롤·줌·롱프레스 메뉴가 끼어들지 않는다.
  상태: 구현과 헤드리스 점검(손가락 3·8·9개, 떼면 리셋, Shift+클릭 디버그) 완료. 남음: 실기기 확인.
- [x] **1.5 결과 발표 & GitHub Pages 배포** — 읽을 곳: 명세 §5.5(동점 방지), §5.6
  `src/engine/scoringEngine.js` + 결과 연출(`src/renderers/resultView.js`).
  완료 기준: LED 카운트업 · 순위 카드 · 꼴찌 연출 · 버튼 3종이 동작하고, MAX/MIN/BLACKJACK과 동점 판정을 검증했으며, 배포 URL에서 동작하고 수집한 데이터가 배포에 반영된다.
  상태: 판정(단위 테스트)·발표 화면·버튼 3종 완료. Actions 배포와 수집 데이터 반영을 확인했다(2026-12-01 — 실행 파일 25개가 커밋본과 같고, 데이터가 11:10 → 15:55 기준으로 바뀜). GAS 트리거로 15분마다 자동 반영되는 것도 확인했다(2026-12-01~02, 해석 결정 #20).

작업 방식:

- 사용자가 따로 요청하지 않으면 한 번에 한 스프린트만 한다. 다음 스프린트나 Phase 2·3 기능을 미리 만들지 않는다.
- **기본 대상은 테이블 가운데 눕혀 둔 폰이다**(가로 화면, 여럿이 둘러앉아 멀티터치). 레이아웃·글자 크기·조작은 그 기준으로 먼저 정하고 점검하며, PC는 그다음이다. 점검 크기: 가로 844×390 · 667×375, 세로 브라우저 390×844(무대가 돌아간다).
- **폰 전용 · Chwazi식**(2026-11-30 사용자 결정): 장소 선택은 동시 터치 하나뿐이다 — 모두가 손가락을 올린 채 버텨야 진행된다. 버튼(다음 판·재도전·다시 뽑기·허브)은 탭으로 누른다. PC 마우스로 게임을 진행하는 기능은 만들지 않는다(개발 확인용 `Shift+클릭` 디버그만 화면 안내 없이 둔다).
- 스프린트가 끝나면 사용자가 무엇을 어떻게 확인하면 되는지(URL, 조작 방법, 실기기 확인 항목) 알려준다. 터치 관련 동작은 PC에서 확인한 것만으로 완료라고 하지 않는다.
- 명세에 없는 결정이 필요할 때: 게임 규칙·화면 경험처럼 제품에 관한 것은 사용자에게 묻고(필요하면 12장 미결 사항에 추가), 기술적 세부는 정해서 진행하되 다른 스프린트에 영향을 주는 것만 11장에 기록한다.

## 3. 개발 명령

Phase 1에는 빌드 단계가 없다(번들러·트랜스파일러·프레임워크·프론트엔드 npm 의존성 없음). 스크립트와 테스트에는 Node 22.9 이상이 필요하다(`--env-file-if-exists`).

```powershell
# 로컬 서버 — file://로 열면 ES Module import와 fetch가 막힌다
node scripts/dev-server.mjs           # 허브 http://localhost:8080/ · 게임 http://localhost:8080/hotspot/ · 폰은 출력되는 '같은 Wi-Fi' 주소로
node scripts/dev-server.mjs 8081      # 포트 변경

# 장소 지도 데이터 생성 — 목록·영역 원본이 바뀔 때만 실행하고 결과를 커밋한다
node scripts/build_place_geo.mjs "data-src/서울시 주요 121장소 목록.xlsx" "data-src/서울시 주요 121장소 영역.zip"

# 실시간 인구 데이터(public/data)는 커밋하지 않는다(해석 결정 #18) — 새로 받은 저장소는 아래 셋 중 하나로 만든다
# 배포된 사이트의 데이터 받기 — 키 없이 실데이터로 개발할 때
node scripts/pull_site_data.mjs

# 실시간 인구 수집 — 키는 .env에서 읽는다(파일이 없거나 값이 비면 기존 JSON 유지)
node --env-file-if-exists=.env scripts/fetch_place_data.mjs
# 자동 갱신(GAS 트리거)과 같은 조건 — 새 15분 구간(0·15·30·45분) 데이터가 나왔을 때만 121곳을 받는다
node --env-file-if-exists=.env scripts/fetch_place_data.mjs --only-new-slot

# 개발용 샘플(임의 값, 화면에 SAMPLE 표시) — 지금 데이터가 실데이터면 --force가 있어야 덮는다
node scripts/fetch_place_data.mjs --sample

# 엔진 단위 테스트 (tests/*.test.mjs)
node --test
```

- 로컬 서버는 `scripts/dev-server.mjs`만 쓴다. 저장소 루트를 서빙하는데 `.env`도 루트에 있고, 범용 정적 서버는 `.env`를 그대로 내보낼 수 있다(`http-server`는 `--no-dotfiles`를 줘도 노출되는 것을 확인했다). `dev-server.mjs`는 점(.)으로 시작하는 경로와 허용 목록 밖의 확장자를 404로 막고 캐시를 끈다. 새 파일 형식(.wasm 등)이 필요하면 허용 목록에 추가한다. GitHub Pages처럼 슬래시 없는 폴더 주소(`/hotspot`)는 `/hotspot/`으로 보내는데, `Location`은 정규화한 같은 사이트 경로로만 만든다(오픈 리다이렉트 방지).
- 처음 실행할 때 Windows 방화벽 창이 뜨면 '개인 네트워크'만 허용한다(폰 테스트용). PC에서만 볼 때는 `$env:HOST = "127.0.0.1"; node scripts/dev-server.mjs`.
- 저장소 루트를 그대로 서빙하므로 로컬과 GitHub Pages의 경로 구조가 같다(해석 결정 #1).
- 로컬에서 수집한 데이터는 사이트에 올라가지 않는다. 사이트 데이터를 바꾸는 것은 배포 워크플로뿐이다(수동 갱신: Actions → `deploy` → Run workflow).
- PC에서는 `Shift+클릭` 디버그 핀으로 판정 로직만 확인할 수 있다(일반 클릭은 무시). 제스처 간섭·진동·롱프레스 메뉴·동시 터치 한계는 실기기에서만 드러난다.

## 4. 아키텍처 — 3계층 분리 (Next.js 이관의 전제)

Phase 3에서 코어를 다시 짜지 않는 것이 목표다. 새 코드를 쓰기 전에 아래 중 어디에 속하는지부터 정한다.

```
hotspot/index.html  (<html data-game="hotspot">, 게임 주소 …/TouchLive/hotspot/)
 └─ src/pages/play.js → src/cartridges/hotspot/hotspotGame.js   조립 + 상태 머신 (룰렛 → 선택 → 락온 → 발표)
     ├─ src/adapters/    데이터 로드 (Phase 1 StaticJsonAdapter → Phase 2 LiveApiAdapter)
     ├─ src/engine/      순수 로직: touchController · rouletteEngine · scoringEngine · rules · types
     └─ src/renderers/   화면: LandscapeStage(가로 무대) · SvgMapCropRenderer + 조준선·말풍선·게이지 HUD
```

Phase 1 기본 폴더 구조다(명세 §8 트리는 지하철 기준이다). 스프린트에서 파일을 더할 수 있다.

```
index.html(메인) · hotspot/index.html(게임) · play.html(예전 주소 → 게임 주소) · .nojekyll · .gitignore · .env.example(.env는 커밋 제외)
.github/workflows/deploy.yml             사이트 배포 + 실시간 인구 갱신(데이터는 배포본에만) · 자동 갱신은 GAS 트리거가 부른다
data-src/                                장소 목록 xlsx · 영역 zip 원본 (지도 데이터 재생성용)
docs/TOUCH_LIVE_SPEC.md
public/assets/seoul_places.geo.json      121곳 영역 폴리곤 + 대표점 (지도 좌표, 정적) · favicon.svg
public/data/places_live.json · meta.json 실시간 인구 (배포 워크플로가 만든다 · 커밋 제외)
scripts/  dev-server.mjs · build_place_geo.mjs · fetch_place_data.mjs · pull_site_data.mjs · gas/deploy_trigger.gs(GAS 트리거)
src/config.js                            경로 설정 한 곳 (해석 결정 #1)
src/styles/control-room.css
src/pages/  hub.js · play.js · screenWakeLock.js   페이지 진입점 · 화면 꺼짐 방지
src/adapters/  dataAdapter.js · staticJsonAdapter.js
src/engine/  types.js · rules.js · touchController.js · rouletteEngine.js · scoringEngine.js
src/renderers/  landscapeStage.js · svgMapCropRenderer.js · hud.js · rouletteView.js · resultView.js · format.js
src/cartridges/  registry.js · hotspot/hotspotGame.js
tests/*.test.mjs · tests/fixtures/       단위 테스트 · 실제 API 응답 · 실데이터 표본(places_live · meta)
```

- **`engine/`** — 프레임워크 비종속 순수 ESM + JSDoc.
  - DOM을 만들거나 고치지 않는다. 예외는 `touchController`가 주입받은 요소에 입력 리스너를 다는 것뿐이다.
  - import 시점에 `window` · `document` · `navigator` · `localStorage`를 건드리지 않는다. Next.js 서버 렌더링과 Node 테스트에서 깨진다. 브라우저 API는 함수 안에서, 가능하면 주입받아 쓴다.
  - 난수와 시계(`Math.random`, `performance.now`)는 주입할 수 있게 만든다. 그래야 테스트하고 재현할 수 있다.
  - 좌표는 세 단계다: 화면(client) → 무대(`LandscapeStage.toLocal`, 무대가 돌아가 있을 수 있다) → 지도(`renderer.localToMap`, 반대는 `mapToLocal` · 길이는 `pxToMap`). 엔진은 지도 좌표로만 계산하고, 스냅 대상(장소별 표시 위치)도 렌더러가 지도 좌표로 넘겨준다(해석 결정 #12).
- **`renderers/`** — `rendererType`별 플러그인. 엔진이 낸 상태를 그리기만 하고 게임 규칙은 판단하지 않는다. 조준선·레이더 파동·말풍선·락온 게이지는 공용 HUD 모듈(`hud.js`)에 둔다.
- **`adapters/`** — 게임 코드는 `dataAdapter.js` 인터페이스에만 의존한다. 어떤 어댑터를 쓸지는 한 곳에서만 정한다. Phase 2 전환은 어댑터 교체만으로 끝나야 한다(게임 코드 수정 0줄).
- **`cartridges/<id>/`** — 게임 전용 상수(섹터 정의 등)와 진입점·상태 머신. 새 종목은 카트리지 + (필요하면) 렌더러 추가로 끝나야 한다.
- **페이지** — 게임 페이지(`hotspot/index.html`)는 `<html data-game="hotspot">`로 카트리지를 정하고, `play.js`가 레지스트리(허용 목록)에서 찾아 동적 import한다. 쿼리 문자열로 임의 경로를 import하지 않는다. 예전 주소 `play.html?game=<id>`는 게임 주소로 보낸다. 새 종목은 `<id>/index.html`을 같은 모양으로 더한다.

## 5. 데이터 계약 (원문: 명세 §4)

- 타입(`RendererType`, `WinConditionType`, `SpotNode`, `MapSector`, `GameCartridge`)은 JSDoc `@typedef`로 `src/engine/types.js` 한 곳에만 정의한다(`export {}`를 넣어 모듈로 만든다). 다른 파일은 `/** @typedef {import('../engine/types.js').GameCartridge} GameCartridge */`처럼 가져다 쓴다. Phase 3에서 그대로 TS `interface`가 된다.
- `src/`의 모든 JS 파일 첫 줄에 `// @ts-check`를 둔다. 그래야 VS Code가 JSDoc 타입을 실제로 검사한다.
- 필드명은 명세 스키마 그대로(camelCase). ID 규칙: 장소는 서울시 장소 코드 `AREA_CD` 그대로(예 `POI009`), 섹터 `sector_<이름>`(hotspot은 추첨 구역이라 `sector_<중심 AREA_CD>_<장소 수>`, 예 `sector_POI009_14`), 카트리지 `hotspot` · `subway` · `cctv-count` 같은 kebab-case.
- `svgX/svgY`, `MapSector.viewBox`, 영역 폴리곤은 모두 같은 지도 좌표계다(해석 결정 #10). 명세 필드명 `svgX/svgY`는 SVG 파일 좌표가 아니어도 그대로 쓴다.
- hotspot의 `SpotNode.meta`는 `PlaceMeta`(혼잡도 등급 · 인구 구간 · 2030 비율 · 장소별 기준 시각)이고, 지오 자산·`meta.json`·라운드 규칙 타입(`GeoAsset` · `DataMeta` · `RoundRule`)도 `types.js`에 있다.
- `metricValue`와 그것을 짐작하게 하는 값(혼잡도 등급·메시지, 인구 구간, 연령 비율)은 결과 발표 전까지 화면 어디에도(툴팁·title·DOM 속성 포함) 노출하지 않는다.
- `updatedAt`은 스크립트 실행 시각이 아니라 원천 데이터의 기준 시각(ISO 8601)이다. 화면에는 항상 KST로 표시한다(`timeZone: 'Asia/Seoul'`). Actions 러너는 UTC다.
- 라운드 필드(`question`, `winCondition`, `targetValue`, `activeSector`)는 JSON에 없고 룰렛이 런타임에 채운다(해석 결정 #2).

## 6. 게임 규칙 핵심 수치 (원문: 명세 §5 — 바꾸려면 명세부터)

| 항목 | 값 |
|---|---|
| 인원 | 동시 터치 2~8명. 화면 위 손가락 수가 곧 인원(입력 없음), 순서대로 8색 배정, 9번째 손가락부터 무시 |
| 스냅 | 화면 어디를 눌러도 가장 가까운 **미점유** 장소로 자석 스냅 — 한 장소에 한 명 |
| 말풍선 | 터치점 위 `60px`(가장자리면 화면 안쪽), `[● 강남역 찜]` 형식(●은 플레이어 색) |
| 락온 | 모든 선택이 `2.5초` 유지되면 확정 + 진동. 손가락 추가·이탈·장소 변경 시 게이지 리셋 |
| 진행 조건 | Chwazi식 — 손가락이 화면에 닿아 있는 동안만 플레이어다. 모두 올린 채 2.5초 버텨야 진행되고, 혼자서는 시작하지 않는다(해석 결정 #13). 명세의 릴레이 모드는 뺐다 |
| PC 디버그 | `Shift+클릭`으로 가상 손가락 핀 배치(화면 안내 없음), 드래그로 이동, 핀을 다시 `Shift+클릭`하면 제거. 일반 클릭은 무시 |
| 구역(섹터) | 판마다 **장소 수 N을 8~20에서 랜덤**으로 뽑고(화면에 보통 크기 마커를 겹치지 않게 놓을 수 있는 수 이하), 랜덤 중심 장소를 가운데 두고 화면에 N곳 안팎이 들어오게 확대한다. **확대한 화면에 보이는 장소는 모두 고를 수 있다**(사용자 지정. 명세는 고정 섹터·"20개 미만", 해석 결정 #3 · #11) |
| 연출 | 서울 전체 지도 `0.8초` → 구역 줌인 · 룰렛 슬롯 `1.5초` · `[🔄 구역/룰 다시 뽑기]` 판당 1회 |
| 승리 조건 | MAX(`highest`) · MIN(`lowest`) · BLACKJACK(`target_closest`, 타깃은 구역 활성 장소 평균 부근에서 랜덤). 화면 문구는 세 명제만 쓴다 — "실시간 인구가 가장 많은 곳" · "…가장 적은 곳" · "…18,400명에 가장 가까운 곳"(해석 결정 #19, 명세 §5.3 문구 대신). MAX·MIN·BLACKJACK은 코드·문서의 이름이고 화면에는 나오지 않는다 |
| 순위 | 1위 면제 ~ 꼴찌 당첨. 판정 순서는 해석 결정 #5 |
| 결과 화면 | `[🎲 다음 판 (새 구역 & 새 룰)]` · `[🔁 같은 구역 재도전]` · `[🏠 메인 허브]` |
| 데이터 갱신 | 15분 구간(0·15·30·45분)마다 — GAS 트리거가 Actions를 부른다(9장, 해석 결정 #20) · Phase 1.5~2 클라이언트 캐시 `localStorage` 5분 TTL |

이 수치는 코드에 흩뿌리지 말고 이름 있는 상수로 `src/engine/rules.js` 한 곳에 모은다.

## 7. 멀티터치 구현 주의사항 (실기기에서 깨지는 지점)

- 플레이 화면(`html`, `body` 포함)과 플레이 영역 CSS: `touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; overscroll-behavior: none;`
- `touchstart` · `touchmove`는 `{ passive: false }`로 등록하고 `e.preventDefault()`를 호출한다. `contextmenu`(안드로이드 롱프레스 메뉴)와 iOS `gesturestart`(핀치 줌)도 막는다. 2.5초 홀드와 정면으로 부딪히는 기본 동작들이다.
- **단, 버튼·토글은 막지 않는다.** `touchstart`에서 `preventDefault`하면 모바일에서 click이 생기지 않아 버튼이 눌리지 않는다. 터치 처리는 지도 영역에서만 하고 버튼 위 이벤트(`e.target.closest('button, a')`)는 건드리지 않는다.
- iOS Safari는 `user-scalable=no`를 무시한다. 줌 차단은 위 CSS와 이벤트 처리로 한다.
- 손가락은 `Touch.identifier`로 추적한다. `TouchList`의 순서·인덱스는 바뀐다. 증감은 `changedTouches`로 처리한다.
- `touchcancel`(OS가 터치를 가로챔)은 `touchend`처럼 처리하고 락온을 리셋한다.
- 실제 터치와 PC 디버그 핀(`Shift+클릭`)을 같은 '포인터 집합'으로 정규화해서 엔진에 넣는다. 그래야 PC에서 확인한 판정 로직이 터치에서도 그대로 돈다.
- 디버그 마우스는 Pointer Events에서 `pointerType === 'mouse'`만 받는다. 터치는 Touch Events로 받으므로 `pointerType === 'touch'`까지 받으면 손가락이 두 번 잡힌다.
- `navigator.vibrate`는 iOS Safari에 없다. 기능 감지 후 호출하고, 시각 피드백을 기본으로 삼는다. 크롬은 그 페이지에서 한 번이라도 탭(손을 뗌)한 뒤에만 진동을 허용한다(`touchstart`만으로는 안 된다). 그래서 손가락을 올린 채 맞는 첫 락온은 진동 없이 지나갈 수 있다 — `navigator.userActivation.hasBeenActive`를 확인하고 부른다.
- 결과 패널처럼 스크롤이 필요한 오버레이는 `data-ui`로 터치 처리에서 빼고 `touch-action: pan-y`를 준다(`body`가 `none`이어도 스크롤 컨테이너 안에서는 동작한다 — 헤드리스에서 확인).
- iPhone은 동시 터치 인식 수가 적고(약 5개) 3손가락 시스템 제스처가 있다. 그래서 아이폰에서는 6인 이상이 어렵다. 대안이던 릴레이 모드는 사용자 결정으로 뺐다(해석 결정 #13). 다시 필요해지면 첫 커밋(57db87f)에 구현이 있다.
- 상단 HUD 바는 노치를 피한다(`viewport-fit=cover` + `env(safe-area-inset-*)`). 가로로 든 아이폰은 노치가 옆에 오므로 지도 좌우 여백도 상단 바의 padding(안전 영역 포함)을 따른다.
- **화면 꺼짐 방지**: 플레이 화면은 Screen Wake Lock(`src/pages/screenWakeLock.js`)으로 화면을 켜 둔다. 탭을 벗어났다 돌아오면 다시 걸고, 거절되면 다음 탭 때 다시 시도한다. **HTTPS나 localhost에서만** 동작한다 — 같은 Wi-Fi의 `http://192.168…` 주소로 폰에서 접속하면 브라우저가 기능을 내주지 않는다(배포 주소에서 확인). 상태는 `<html data-wake-lock>`(on · off · unsupported)에 남는다.
- **가로 무대**(해석 결정 #15): 플레이 화면은 늘 가로다. 브라우저가 세로(회전 잠금 등)면 `LandscapeStage`가 무대(`.game`)를 시계 방향 90° 돌린다. 그래서
  - 무대 안 배치에 `getBoundingClientRect`를 쓰지 않는다(돌아간 상자가 나온다). `offsetTop` · `offsetHeight` · `clientWidth`를 쓴다.
  - 무대 안 요소는 `position: fixed`가 아니라 `absolute`다.
  - CSS 미디어 쿼리는 돌리기 전의 브라우저 크기를 보므로, 게임 화면의 크기별 스타일은 무대 클래스(`.is-short` = 무대 높이 500px 이하, `.is-rotated`)로 건다.
  - 노치 안전 영역은 `--sa-top/right/bottom/left` 변수로 쓰고, 무대가 돌아가면 방향을 바꿔 붙인다.
  - 회전하면 지도·마커·스냅 대상이 다시 배치된다. 결과 패널은 늘 오른쪽에 서고 [제목 / 스크롤되는 순위 목록 / 늘 보이는 버튼] 구조다.
  - 전체 화면 API가 있는 브라우저(안드로이드 등)에는 상단 오른쪽에 전체 화면 버튼을 보이고, 가능하면 가로로 고정한다. 아이폰은 API가 없어 버튼을 숨긴다.
- 하단 안내 문구는 비어 있어도 자리를 남긴다 — 높이가 바뀌면 이미 배치한 마커가 문구 밑에 깔린다.

## 8. 비주얼 시스템 (원문: 명세 §3)

- 색·폰트 토큰은 `src/styles/control-room.css`의 `:root` CSS 변수가 원본이다. JS·HTML에 hex를 하드코딩하지 말고 변수명(`--player-1` …)으로 참조한다.
  - 배경 `#0B0F19` + 미세한 그리드/도트 매트릭스
  - 상태색: LIVE 그린 `#10B981` · 경보/카운트다운 앰버 `#F59E0B` · 꼴찌 레드 `#EF4444`
  - 플레이어 8색: 시안 · 마젠타 · 라임 · 오렌지 · 바이올렛 · 골드 · 코랄 · 아쿠아. hex는 1.1에서 정하되 서로 확실히 구분되고 상태색과 헷갈리지 않게 한다(라임↔LIVE 그린, 골드·오렌지↔앰버, 코랄↔꼴찌 레드, 시안↔아쿠아 주의).
- 지도: 배경 지도(타일) 없이 121곳 영역 폴리곤을 관제 레이더처럼 직접 그린다(외부 지도 라이브러리·타일 없음). 영역이 서로 겹치므로 큰 영역을 아래에, 작은 영역을 위에 그린다.
- 터치 이펙트: 회전하는 십자 조준선 + 레이더 스캔 파동. 2.5초 동안 조준선이 좁혀지며 `LOCKED`.
- **글씨 크기**(해석 결정 #17): 테이블 가운데 놓인 폰을 둘러앉아 보는 거리다. 장소 이름 15px 굵게 + 어두운 바탕(자리가 모자랄 때만 14px), 질문 18~19px, 안내 16px, 말풍선 17px, 결과 장소명 18px · 값 26px. 마커 상자 크기(`svgMapCropRenderer.js`의 `MARKER_BOX*`)는 CSS 마커 크기와 함께 바꾼다.
- 화면 배치(가로 무대): 위 [홈 · 질문 · 다시 뽑기 · 전체 화면], 아래 [텔레메트리 · 안내], 가운데 지도. 룰 이름 배지는 두지 않는다 — 질문이 곧 룰이다(해석 결정 #19).
- 숫자·시각: 모노스페이스 + `font-variant-numeric: tabular-nums`(카운트업 중 자릿수가 흔들리지 않게).
- 상단 텔레메트리 배지 상시 노출: `● LIVE | 15:55 갱신 | SECTOR: 광화문·덕수궁 일대 (14곳)`. 샘플 데이터면 LIVE 대신 `SAMPLE`을 LIVE 그린이 아닌 색으로 보인다(해석 결정 #14).
- 출처 푸터(문구 그대로): "본 서비스는 서울열린데이터광장 및 공공데이터포털의 공공데이터를 활용하여 제작되었습니다." 지도도 서울열린데이터광장 데이터(주요 121장소 영역)로 그린다. 데이터셋 이용 조건(공공누리 유형 등)은 1.2에서 확인해 푸터에 반영한다.

## 9. 데이터 파이프라인과 API 키 (원문: 명세 §5.5 — Phase 1 데이터는 이 장이 원본)

**원본 데이터** (2026-11-30 확인)

- 장소 목록 `서울시 주요 121장소 목록.xlsx`: 열 `CATEGORY` · `NO` · `AREA_CD` · `AREA_NM` · `ENG_NM`. 분류는 관광특구 7 · 고궁·문화유산 5 · 인구밀집지역 48 · 발달상권 28 · 공원 33. 코드는 `POI001`~`POI131`이고 빈 번호가 있다.
- 장소 영역 `서울시 주요 121장소 영역.zip`: Shapefile Polygon 121개, WGS84 경위도(`.prj` GCS_WGS_1984), DBF는 UTF-8이고 필드는 `AREA_CD` · `CATEGORY` · `AREA_NM`. 목록과 121곳의 코드·이름·분류가 모두 일치한다. 북서울꿈의숲만 영역이 두 조각이다.
- 영역끼리 겹친다. 한 영역이 다른 장소를 거의 통째로 품는 경우가 16쌍이다(잠실 관광특구 ⊃ 잠실역·잠실롯데타워·석촌호수, 명동 관광특구 ⊃ 북창동 먹자골목·남대문시장, 광화문·덕수궁 ⊃ 광화문광장·시의회 앞, 여의도 ⊃ 여의도한강공원·여의서로 등). 한강공원처럼 휜 영역은 무게중심이 영역 밖에 떨어진다.
- 장소 간격: 가장 가까운 장소까지 최소 106 m, 하위 10% 234 m, 중앙값 1.0 km. 도심은 빽빽하고 외곽은 듬성하다. 전체 범위는 약 33 × 27 km, 면적은 0.01~5.3 km²(가장 큰 곳은 아차산·청계산·여의도).
- 원본 두 파일은 `data-src/`에 있다(로컬 dev-server는 .xlsx·.zip을 서빙하지 않는다).
- 실데이터 분포(2026-11-30 16:25 기준): 구간 중앙값 50~167,500명(중앙값 11,000명). 구간 폭이 100·500·2,000·5,000명이라 중앙값이 같은 그룹이 26개 생겼고, 2차 기준을 쓰면 완전 동률은 1개 그룹만 남았다 — 동점 방지(해석 결정 #6)가 실제로 필요하다.

**실시간 API** (2026-11-30 확인)

- 호출: `http://openapi.seoul.go.kr:8088/{KEY}/json/citydata_ppltn/1/5/{AREA_NM}` — 한 번에 한 장소, 응답 약 2 KB, 인구 블록(`LIVE_PPLTN_STTS`)만 온다. 같은 블록이 `citydata`(실시간 도시데이터 전체, 약 150 KB — 도로·주차·날씨·따릉이 등 포함)에도 있으니 다른 지표가 필요해지면 서비스명만 바꾼다.
- 쓰는 필드: `AREA_CD` · `AREA_NM` · `AREA_CONGEST_LVL`(여유·보통·약간 붐빔·붐빔) · `AREA_PPLTN_MIN` · `AREA_PPLTN_MAX` · `PPLTN_RATE_20` · `PPLTN_RATE_30` · `PPLTN_TIME`(KST `YYYY-MM-DD HH:mm`). 숫자도 문자열로 온다.
- **샘플 키 함정**: 공개 키 `sample`은 어떤 장소를 요청해도 광화문·덕수궁(POI009) 한 곳만 돌려준다(`citydata` · `citydata_ppltn` 모두, 없는 장소명도 마찬가지). 그래서 121곳 실데이터에는 `SEOUL_API_KEY`가 필요하고, 수집 스크립트는 응답의 `AREA_CD`가 요청한 장소와 같은지 반드시 확인한다.
- 응답에 CORS 헤더가 없고 제공 주소가 HTTP(`:8088`)다. HTTPS인 GitHub Pages에서는 어차피 부를 수 없다.

**원칙**

- **브라우저에서 공공 API를 직접 호출하지 않는다.** CORS·HTTPS 문제, 일일 호출 한도, 키 노출 때문이다. Phase 1은 GitHub Actions만, Phase 2부터는 GCP Functions 프록시가 호출한다.
- **API 키는 환경변수로만 읽는다.** 키 이름·발급처·용도의 원본은 [.env.example](.env.example)이다. 키를 추가·변경하면 `.env.example`과 `.env`를 함께 고친다.
  - Phase 1: `SEOUL_API_KEY`(실데이터에 필수. 없으면 샘플로만 동작한다)
  - Phase 2: `DATA_GO_KR_API_KEY`(지하철 혼잡도·기상청·에어코리아), `ITS_API_KEY`(CCTV), `EXPRESSWAY_API_KEY`(VDS, 선택), `OPINET_API_KEY`(유가). 지하철 승하차·따릉이는 `SEOUL_API_KEY`를 그대로 쓴다.
  - 로컬은 `.env`(커밋 제외), GitHub Actions는 같은 이름의 Repository Secrets, Phase 2 GCP Functions는 Secret Manager.
  - 빈 문자열은 키 없음으로 처리한다. 공공데이터포털 키는 Decoding 키를 저장하고 `URLSearchParams`로 인코딩한다(Encoding 키를 쓰면 이중 인코딩).
  - 키를 코드·JSON·로그·커밋·프론트엔드(`src/`, `public/`)에 남기지 않는다. `.env`의 내용을 출력하거나 대화로 옮기지 않는다(필요하면 키가 채워졌는지만 확인한다).
- 수집 스크립트는 Node 내장 `fetch`만 쓴다(의존성 0 지향). 공공 API 원천 필드명은 스크립트 안에서만 다루고, 프론트엔드는 정규화된 `GameCartridge` 필드만 안다.

**수집** (`scripts/fetch_place_data.mjs`)

- 장소 목록은 `public/assets/seoul_places.geo.json`에서 읽는다. 121곳을 동시 요청 수를 제한해(예: 4개) 받고, 요청마다 타임아웃과 1회 재시도를 둔다.
- 정규화: `metricValue` = (`AREA_PPLTN_MIN` + `AREA_PPLTN_MAX`) / 2, `tieBreakerValue`는 해석 결정 #6, `metricUnit` = `"명"`, `svgX/svgY`는 지오 파일의 대표점, `meta`에는 혼잡도 등급·인구 구간·2030 비율·장소별 기준 시각·분류를 넣는다.
- 전체 `updatedAt`은 장소별 `PPLTN_TIME` 중 가장 최근 값을 `+09:00` ISO 8601로 바꾼 것이다.
- 쓰기 전에 검증한다: 응답 코드 = 요청 코드, 숫자 파싱, 유효 장소 수가 기준(스크립트 상수) 이상. 키 없음·API 오류·검증 실패면 **기존 JSON을 덮어쓰지 않고** 끝낸다(직전 정상 데이터 유지). 로컬에서 키가 없으면 경고만 하고 샘플을 그대로 둔다.
- 출력: `public/data/places_live.json`(라운드와 무관한 `GameCartridge` 부분, 해석 결정 #2), `public/data/meta.json`(허브 티커용 — 갱신 시각, 등급별 장소 수, `source: "live" | "sample"`). 커밋하지 않는다(`.gitignore`) — 배포 워크플로가 Pages 배포본에만 넣는다(해석 결정 #18).
- 인증키 오류는 JSON을 요청해도 XML(`<CODE>INFO-100</CODE>`)로 온다. 스크립트는 두 형식을 다 읽고, INFO-100이면 나머지 요청을 멈춘다.
- `--sample`은 실데이터와 같은 정규화를 거친 임의 값(장소 id로 고정)을 만들고 `meta.json`에 `source: "sample"`을 쓴다. 지금 데이터가 실데이터면 `--force` 없이는 덮지 않는다.
- `--only-new-slot`(자동 갱신·push용): 목록 첫 장소 하나만 먼저 받아, 원천 기준 시각이 저장된 `updatedAt`(워크플로에서는 배포된 사이트에서 받은 것)보다 새 15분 구간(0·15·30·45분)에 들어섰을 때만 121곳을 받는다(`needsRefresh`). 실행이 몰리거나 겹쳐도 같은 구간을 두 번 받거나 배포하지 않는다. 확인용 요청이 실패하면 121곳을 그대로 받는다.
- 서울시 인구 데이터는 30분 남짓 늦게 올라온다(2026-12-01 11:10에 받은 최신 기준 시각이 10:35). 정각에 받아도 정각 데이터는 아직 없다.

**배포 워크플로** (`.github/workflows/deploy.yml` — Pages 소스: GitHub Actions, 해석 결정 #18)

- 데이터는 커밋하지 않는다. 저장소 루트에 `public/data/*.json`을 더해 Pages에 바로 배포한다(`upload-pages-artifact`가 `.git` · `.github` · 점으로 시작하는 파일을 뺀다). main에는 코드 커밋만 남는다.
- 순서: ① 배포된 사이트에서 직전 데이터를 받는다(`pull_site_data.mjs` — 검증을 통과해야만 쓴다) ② 수집 ③ 배포할지 정한다 ④ 배포(`github-pages` 환경). 배포하지 않는 실행은 ④를 건너뛰어 Deployments 기록도 남지 않는다.
- `push`(main): 코드 배포. 새 15분 구간 데이터가 나왔으면 함께 받고(`--only-new-slot`), 수집이 실패해도 직전 데이터로 배포한다.
- `workflow_dispatch` 입력 `mode`: `full`(기본 — 수동 갱신)은 늘 121곳을 받아 배포한다. 로컬에서 수집한 데이터는 사이트에 올라가지 않으므로 수동 갱신은 이것뿐이다. `new-slot`은 자동 갱신(GAS 트리거)용이다 — `--only-new-slot`으로 받고, 새 데이터나 아직 배포되지 않은 코드(마지막 `github-pages` 배포의 커밋과 비교)가 있을 때만 배포한다.
- **GAS 트리거**(`scripts/gas/deploy_trigger.gs`, 해석 결정 #20): Google Apps Script가 5분마다 돌며 15분 구간마다 한 번(`OFFSET_MIN` 6 → :06·:21·:36·:51 직후) `mode: new-slot`으로 deploy를 부른다. 2026-12-01 18:29 설치 후 :09·:24·:39·:54에 실행된다. GitHub 토큰(fine-grained — 이 저장소만, Actions 읽기·쓰기만)은 GAS 스크립트 속성 `GITHUB_TOKEN`에만 둔다. 저장소·`.env`·대화에는 두지 않는다. 설치 순서는 파일 머리말에 있다.
- 자동·수동 실행에서 수집이 실패하면 실행이 실패로 끝나고 배포하지 않는다(지금 사이트 유지). 직전 데이터도 못 받고 수집도 실패해 배포할 데이터가 없으면 push도 배포하지 않는다. Secret `SEOUL_API_KEY`가 없으면 수집을 건너뛰고 직전 데이터를 쓴다.
- 서울시 API가 응답하지 않으면 요청마다 시간 초과를 기다리느라 수집이 작업 제한(10분)에 걸려 실행이 취소된다 — 2026-12-01 19:24~20:54에 실패·취소 8건, 21:09에 저절로 회복(12장 #5).
- `concurrency`(`pages`)로 한 번에 하나만 돈다. Pages CDN은 최대 10분 묵은 사본을 주고 쿼리·`no-cache`로도 우회되지 않는다(2026-12-01 확인). 그래서 배포 직후의 실행은 비교 기준이 한 구간 늦을 수 있는데, 그러면 121곳을 한 번 더 받을 뿐이다.
- 호출량은 121곳 × 하루 96구간 ≈ 11,600회 + 확인용 1곳 × 96회다. 열린데이터광장 이용안내상 하루 한도는 실시간 지하철 API(1,000건)에만 있고 실시간 도시데이터에는 없다(1회 최대 1,000건은 한 요청의 행 수 제한이라 상관없다). 실제로 2026-12-01 하루 1,000회를 넘겨도 정상이었다. 원천은 5분마다 갱신된다 — 구간을 줄일지는 12장 #6.
- GitHub 예약 실행(`schedule`)은 쓰지 않는다. 이 저장소에서 거의 돌지 않았다 — `*/15`에서 17시간 동안 1번, `2-59/5`에서 40분 동안 0번, `14,29,44,59`에서 4시간 반(시도 시각 18번) 동안 0번(2026-12-01, GitHub 문서: 예약 실행은 늦거나 빠질 수 있다). 저장소·계정·Secret·권한 설정에는 문제가 없었다(그 1번은 성공). 그래서 자동 갱신은 GAS 트리거가 맡는다(해석 결정 #20).
- 직접 만든 Actions 워크플로로 배포하면 Pages의 '빌드 시간당 10회' 소프트 한도가 적용되지 않는다(GitHub 문서). 그래도 데이터 배포는 15분 구간마다 한 번 이하다. UI는 갱신 주기를 약속하지 말고 `updatedAt`을 보여준다.

## 10. 코딩 컨벤션

- 파일 camelCase(`touchController.js`), 클래스 PascalCase(`SvgMapCropRenderer`), ESM named export 우선, 공개 함수에는 JSDoc.
- 식별자·파일명은 영어, UI 문구·주석·문서는 한국어.
- 경로는 항상 상대경로(`./…`)로 쓴다. `/`로 시작하는 루트 절대경로는 `/TouchLive/` 서브경로 배포에서 깨진다. `fetch()`의 상대경로는 모듈 파일이 아니라 **페이지 URL** 기준으로 풀린다는 점에 주의한다 — 페이지가 `/`와 `/hotspot/` 두 곳에 있으므로 데이터·에셋·페이지 주소는 `src/config.js`가 모듈 위치(`import.meta.url`) 기준으로 만든 것만 쓴다(해석 결정 #16).
- 원본 파일(xlsx·zip)은 의존성 없이 읽는다. zip은 Node 내장 `zlib.inflateRawSync`로 메모리에서 풀고 XML·DBF·SHP는 직접 파싱한다. 디스크에 압축을 풀지 않는다.
- 엔진 순수 로직(scoring · roulette · 터치 상태)은 `tests/*.test.mjs` + `node --test`로 검증한다. package.json을 만들게 되면 `"type": "module"`을 넣는다.
- Phase 1에는 Next.js · TypeScript · Tailwind · 번들러 · GCP 코드를 들이지 않는다. 외부 라이브러리나 CDN을 추가하기 전에는 사용자에게 묻는다.

## 11. 해석 결정 (명세의 모순·누락을 이렇게 정리했다)

1. **경로·배포 모델** — 명세 트리는 `public/`을 "Pages 루트"라 하지만 `index.html` · `play.html` · `src/`가 그 밖에 있어 그대로는 성립하지 않는다. Phase 1은 **저장소 루트를 그대로 서빙**한다(Pages 소스는 GitHub Actions — 배포 워크플로가 저장소 루트에 실시간 데이터를 더해 올린다, #18. 루트의 `.nojekyll`은 브랜치 배포로 되돌릴 때를 위해 남겨 둔다). 데이터·에셋은 `./public/data/…`, `./public/assets/…`로 참조하고, 명세 본문의 `data/*.json`은 `public/data/*.json`을 뜻한다. 기본 경로는 `src/config.js` 한 곳에 두어 Next.js 이관 때(`public/`이 `/`로 서빙됨) 한 줄만 바꾼다.
2. **JSON과 라운드의 분리** — `places_live.json`에는 라운드와 무관한 부분(`id`, `title`, `rendererType`, `updatedAt`, `attribution`, `nodes`)만 담는다. `question` · `winCondition` · `targetValue` · `activeSector`는 룰렛이 매 판 채워 완전한 `GameCartridge`를 만든다. 영역 폴리곤은 `seoul_places.geo.json`(정적)에 따로 두고 렌더러만 읽는다.
3. **구역 장소 수는 '활성 장소' 기준** — 활성 = 이번 데이터에 유효한 값이 있는 장소. 한 구역의 활성 장소 수 N은 판마다 8~20에서 균등 랜덤으로 뽑는다(2026-11-30 사용자 지정. 명세의 "20개 미만" 대신 이 범위를 따른다). 전체 활성 장소가 N보다 적으면 있는 만큼 쓰고, 8곳 미만이면 판을 시작하지 않고 데이터 오류를 보인다. 최소 8곳 = 최대 인원 8명이라 손가락마다 빈 장소가 항상 있다.
4. **이름 매핑** — 승리 조건 이름 MAX/MIN/BLACKJACK(명세·문서·주석) ↔ 코드 값 `highest`/`lowest`/`target_closest`. 화면에는 이름 대신 명제를 쓴다(#19). 렌더러: `svg_map_crop`→`SvgMapCropRenderer`(Phase 1은 영역 폴리곤으로 SVG를 직접 그리고, Phase 2 지하철은 같은 렌더러에 노선도 SVG 입력을 더한다), `snapshot_roi`→`SnapshotRoiRenderer`, `hex_grid`→`HexGridRenderer`, `card_grid`→`CardGridRenderer`. 명세 다이어그램의 `GridTileRenderer`는 hex/card 그리드의 총칭(공통 베이스)이고, `DynamicAutoRenderer`는 새 타입이 아니라 Phase 3에서 위 타입 중 하나를 고르는 선택 로직이다.
5. **판정 순서** — 1차 `metricValue`(BLACKJACK은 `|metricValue − targetValue|`, 위아래 무관·버스트 없음), 2차 `tieBreakerValue`. 같은 데이터·같은 선택이면 항상 같은 결과가 나와야 한다. 랜덤은 룰렛(구역·룰·타깃)에만 쓴다.
6. **동점 방지 값** — 인구는 구간(`AREA_PPLTN_MIN`~`AREA_PPLTN_MAX`)으로 와서 동점이 잦다. `metricValue` = 구간 중앙값, `tieBreakerValue` = 명세의 PrecisionScore = `metricValue` × `TARGET_AGE_RATE` / 100. `TARGET_AGE_RATE`는 기본안으로 `PPLTN_RATE_20` + `PPLTN_RATE_30`(결과 카드의 '2030 비율'과 같은 값)을 쓰고 미결 #1에서 확정한다. 수집 스크립트가 계산해 JSON에 넣는다.
7. **그리기와 로직의 분리** — 명세 Sprint 1.4는 조준선·말풍선을 `touchController.js`에 묶어 설명하지만, 3계층 원칙에 따라 `touchController`는 입력 → 상태(플레이어, 스냅된 장소, 락온 진행률)만 만들고 그리기는 렌더러 계층이 맡는다.
8. **타입·상수·경로 파일 추가** — 명세 트리에 없는 `src/engine/types.js`(5장), `src/engine/rules.js`(6장 수치), `src/config.js`(경로)를 둔다.
9. **Phase 1 전환** (2026-11-30, 사용자 결정) — 역 단위 지하철 데이터가 실시간성이 부족해 Phase 1 종목을 서울 주요 121장소 실시간 인구(`hotspot`)로 바꾸고, 지하철 종목(`subway`)은 설계·미결 사항째로 Phase 2로 옮겼다(13장). 명세를 고치기 전까지 Phase 범위·데이터·파일 구성은 이 파일이 우선하고, 명세 §5.2 · §5.5 · §8 · §9의 지하철 내용은 Phase 2 자료로 읽는다.
10. **지도 좌표** — 영역은 WGS84 경위도다. 빌드 스크립트가 서울 중심 고정 투영(등장방형, 1단위 = 1 m, x 동쪽·y 남쪽, 정수로 반올림)으로 바꾸고 폴리곤을 단순화해 `seoul_places.geo.json`에 넣는다. 프론트엔드는 투영을 모른다. 장소 대표점(`svgX/svgY`)은 무게중심이 아니라 영역 안에서 경계와 가장 먼 점이다(휜 영역은 무게중심이 밖에 떨어진다).
11. **구역 추첨과 선택 범위** (사용자 결정: 2026-11-30 "확대 장소 수는 랜덤", 2026-12-01 "확대만 해 주고 보이는 곳은 모두 선택") — 고정 섹터를 두지 않는다.
    - 룰렛이 판마다 장소 수 N(8~20, 보통 크기 마커를 겹치지 않게 놓을 수 있는 수 이하)과 중심 장소(활성 장소 중 균등 랜덤)를 뽑는다.
    - 엔진 `frameByCount`가 중심에서 화면 비율의 상자를 키워 N곳이 들어오는 가장 작은 상자를 찾는다(`max(|dx|, |dy|·비율)`로 정렬). 그래서 도심은 좁게, 외곽은 넓게 확대된다.
    - 멤버는 줌하는 순간 렌더러 `planView`가 확정한다: 확대한 지도 영역(HUD 밖, 경계 포함)에 보이는 활성 장소 전부다. 추첨 때와 HUD 높이(질문 줄 수)가 달라도 '보이는 것 = 고를 수 있는 것'이 지켜진다. 작은 마커로도 겹치지 않게 놓을 수 없을 만큼 많이 보이면 중심 기준으로 조금씩 더 확대한다(8곳 아래로는 줄이지 않는다). 그래서 장소 수는 가끔 20을 조금 넘을 수 있다.
    - 구역 이름은 "<중심 장소> 일대"이고, 룰렛에는 이름만, 장소 수는 줌한 뒤 텔레메트리에 보인다. `[🔄 구역/룰 다시 뽑기]`는 N·중심·룰을 모두 새로 뽑고, `[🔁 같은 구역 재도전]`은 같은 화면(멤버)을 그대로 쓴다.
12. **마커 겹침과 스냅 대상** — 도심은 장소 간격이 100~250 m라 대표점에 마커를 그대로 찍으면 겹친다. 렌더러가 화면 크기에 맞춰 마커를 손가락 크기 이상으로 벌린 표시 위치를 계산하고 실제 위치와 지시선으로 잇는다. 엔진의 자석 스냅은 이 표시 위치(지도 좌표로 환산)를 대상으로 한다.
13. **입력 방식 — 폰 전용 Chwazi식** (2026-11-30 사용자 결정: "어차피 폰으로만 할 거라 Chwazi처럼 모두가 손을 올려야 진행되도록") — 장소 선택은 동시 터치 하나뿐이다. 손가락이 화면에 닿아 있는 동안만 플레이어이고, 2명 이상이 그대로 2.5초 버티면 락온한다. 손가락을 떼거나 새로 올리면 게이지가 처음부터다. 명세 §5.4의 릴레이 모드(`[👆 동시 터치 / 🔄 돌아가며 찍기]`)와 앞서 넣었던 마우스 클릭 핀은 뺐다. PC에는 명세의 `Shift+클릭` 디버그 핀만 화면 안내 없이 남긴다.
14. **샘플 데이터 표시** — 키가 없을 때 쓰는 개발용 샘플은 값이 임의다. `meta.json`에 `source: "sample"`을 넣고 UI는 `● LIVE` 대신 `SAMPLE`을 보인다. 임의 값이 실시간처럼 보이지 않게 하기 위해서다.
15. **가로 무대** (2026-12-01 사용자 결정: "더 넓게 쓰기 위해 가로로") — 플레이 화면은 늘 가로다. 회전 잠금을 켠 폰도 가로로 보이도록, 브라우저가 세로면 무대를 시계 방향 90° 돌려 그린다(`src/renderers/landscapeStage.js`). 폰을 왼쪽으로 눕히면(가로 기본 방향) 바로 읽힌다. 구현 주의는 7장 '가로 무대'.
16. **게임별 주소** (2026-12-01 사용자 결정) — 메인은 `/`, 게임은 `/<카트리지 id>/`(예: `/hotspot/`)로 바로 들어간다. 페이지 위치가 둘로 나뉘므로 `src/config.js`는 페이지 기준 상대경로 대신 `import.meta.url`(모듈 위치)로 저장소 루트를 구해 데이터·에셋·허브·게임 주소를 만든다. HTML의 정적 링크·스크립트는 각 페이지 기준 상대경로(`./hotspot/`, `../src/…`)다.
17. **글씨 크기** (2026-12-01 사용자 결정: "모두가 가운데 놓인 폰을 보니 글씨가 잘 안 보인다") — 8장 '글씨 크기'를 따른다. 글씨를 줄여 장소를 더 넣기보다, 장소 수 상한을 보통 크기 마커가 들어가는 수로 낮춘다(작은 마커는 예외적인 경우만).
18. **실시간 데이터는 커밋하지 않는다** (2026-12-01 사용자 결정: "커밋에 쌓이는 게 불만") — `public/data/*.json`은 저장소에 두지 않고(`.gitignore`) 배포 워크플로가 Pages 배포본에만 넣는다(Pages 소스: GitHub Actions, 9장 배포 워크플로).
    - 직전 데이터의 원본은 배포된 사이트다. 다음 실행이 내려받아 비교 기준으로 쓰고, 새로 받지 못하면 그대로 다시 올린다. 데이터 이력은 남지 않는다.
    - 로컬은 `pull_site_data.mjs`(배포본 받기, 키 불필요) · 수집 · `--sample` 중 하나로 데이터를 만든다. 테스트는 실데이터 표본(`tests/fixtures/places_live.json` · `meta.json`, 2026-12-01 11:10 기준)을 쓰고, 지오 자산이나 정규화가 바뀌면 표본을 다시 받는다.
    - 이미 커밋된 데이터(57db87f · b5f87be · ffd02d5 · 722e43f)는 히스토리에 그대로 둔다(지우려면 강제 푸시가 필요하다).
19. **룰 문구는 세 명제만** (2026-12-02 사용자 결정: "꿀통이라던가 그런 워딩이 게임을 이해하기 복잡하게 만드는 거 같아 — 가장 많은, 가장 적은, ~~명에 가까운 명확한 명제만") — 명세 §5.3의 질문 문구 대신 쓴다.
    - 룰 이름은 "가장 많은 곳" · "가장 적은 곳" · "18,400명에 가장 가까운 곳"뿐이고, 질문은 그 앞에 "실시간 인구가 "를 붙인 것이다(`hotspotGame.js`의 `ruleLabel` · `questionFor`, `tests/hotspotWording.test.mjs`). 허브 설명도 같은 말을 쓴다.
    - 꾸밈말(꿀통·한산한·딱·찍어라·찾아라)과 영어 룰 이름 배지(MAX·MIN·BLACKJACK — 상단 질문 옆, 결과 머리)는 화면에서 뺐다. 룰렛 룰 릴은 명제를 그대로 보이고, 길면 두 줄로 나눈다.
    - 룰 릴에서 스쳐 지나가는 이름의 숫자 자리는 "○○"다. 구역 평균처럼 데이터에서 만든 수는 발표 전 힌트가 되기 때문이다(5장).
20. **자동 갱신은 GAS 트리거** (2026-12-01 사용자 결정: "그냥 google GAS 사용해도 되는거 아니야?") — GitHub 예약 실행이 이 저장소에서 거의 돌지 않아(9장) 워크플로에서 뺐고, Google Apps Script(`scripts/gas/deploy_trigger.gs`)가 5분마다 돌며 15분 구간마다 한 번 deploy 워크플로를 `mode: new-slot`으로 부른다.
    - 토큰을 외부 크론 서비스에 맡기지 않고 본인 Google 계정에서 돈다. GitHub fine-grained 토큰(이 저장소만, Actions 읽기·쓰기만)은 GAS 스크립트 속성 `GITHUB_TOKEN`에만 둔다.
    - 구간 시작은 `OFFSET_MIN` 6(:06·:21·:36·:51 직후 — 서울시 데이터가 기준 시각보다 30~35분 늦게 올라온 직후). 2026-12-01 18:29 설치, 이후 :09·:24·:39·:54에 실행된다.
    - 검토한 다른 방법: cron-job.org(토큰을 외부 서비스에 둔다), Cloudflare Workers 크론(스크립트 배포 필요), Google Cloud Scheduler(결제 계정 필요), 환경 대기 타이머 연쇄(Deployments 기록이 쌓이고 끊기면 수동으로 잇는다), 러너 상시 루프(러너를 24시간 붙잡는다).

## 12. 미결 사항 (사용자에게 확인하고, 정해지면 11장으로 옮긴다)

1~4는 **기본안으로 구현해 두었다**. 사용자가 다른 답을 주면 해당 코드만 고친다. 5·6은 지금 동작 그대로 두고 사용자 답을 기다린다.

1. **[1.5] 완전 동률** — 2차 기준까지 같을 때의 처리, 그리고 `TARGET_AGE_RATE`가 20대인지 20·30대인지(명세에 '20대 비율'과 '2030 비율'이 섞여 있다). 구현한 기본안: 20·30대 합, 완전 동률은 공동 순위(1, 2, 2, 4…)이고 공동 꼴찌는 모두 당첨, 전원 동률이면 당첨자 없음(`scoringEngine.js`).
2. **[1.1] 허브 티커 스포일러** — "현재 가장 붐비는 곳"이나 장소별 혼잡도 노출이 MAX/MIN 라운드의 정답 힌트가 될 수 있다. 구현한 기본안: 장소별 값 없이 갱신 시각과 등급별 장소 수만 보인다(`hub.js`).
3. **[1.5] 같은 구역 재도전** — 룰·타깃도 다시 뽑는지(직전 판에 공개된 수치로 답이 보일 수 있다). 구현한 기본안: 같은 멤버로 룰·타깃만 새로 뽑고, 그 판에는 다시 뽑기가 없다(`hotspotGame.js`).
4. **[1.3] 겹치는 장소** — 다른 장소를 품은 영역(관광특구 등 16쌍)을 품긴 장소와 한 구역에 같이 넣을지. 가까운 순으로 뽑으면 대개 함께 들어오고, 그러면 MAX 라운드에서 큰 영역이 유리하다. 구현한 기본안: 같이 넣는다(결과는 데이터가 정한다).
5. **[1.2] 서울시 API 장애 때 실행 처리** — API가 응답하지 않으면 요청마다 시간 초과를 기다리느라 수집이 작업 제한(10분)에 걸려 취소·실패하고, 그때마다 GitHub 실패 알림 메일이 간다(2026-12-01 19:24~20:54, 8건 — 9장). 제안: 확인용 요청(첫 장소)이 시간 초과·연결 오류면 이번 구간은 경고만 남기고 건너뛰고(다음 구간에 다시 시도), 121곳 수집 중 실패가 연달아 나오면 일찍 멈춘다. 지금은 그대로다.
6. **[1.2] 갱신 간격** — 서울시 실시간 인구는 5분마다 갱신된다(열린데이터광장 FAQ, 121곳이 같은 시각). 지금은 15분 구간이다. 5분으로 줄이면 화면 데이터가 평균 5분(최대 10분) 더 새롭지만, 호출(하루 약 35,000회)과 Actions 실행·배포 기록이 3배가 된다. 바꾸려면 GAS `SLOT_MIN`과 수집 스크립트 `REFRESH_SLOT_MIN`을 함께 바꾼다. 2026-12-01 사용자: "굳이 15분으로 해야하는 이유가 뭐지??" — 한도 확인 뒤 결정 대기.

## 13. Phase 2 · 3 메모 (지금 만들지 않지만 막지도 않는다)

- **Phase 2 · 지하철 실시간 인구 내기(`subway`, 구 Phase 1)** — 명세 §5.2 · §5.5 · §8 · §9의 설계를 그대로 옮겨 왔다.
  - 화면: 노선도 SVG 확대(`svg_map_crop` — `SvgMapCropRenderer`에 노선도 SVG 입력을 더한다). 섹터 풀은 도심·종로, 강남·서초, 홍대·신촌·여의도, 성수·건대·잠실, 동북, 서남. 활성 역 = 노선도 SVG에 id가 있고 데이터에도 있는 역.
  - 파일: `public/assets/seoul_metro.svg`, `scripts/fetch_subway_data.mjs`, `.github/workflows/update-subway.yml`, `public/data/subway_live.json`, `src/cartridges/subway/{sectors,subwayGame}.js`.
  - 데이터: 역 단위 혼잡도 또는 승하차 인원(공공데이터포털 `DATA_GO_KR_API_KEY` 또는 `SEOUL_API_KEY`). 역 ID는 `st_<로마자>`(SVG 요소 id와 같음, 예 `st_gangnam`).
  - 넘겨받은 미결: (1) 실데이터가 섹터마다 활성 역 8개를 채울 만큼 역을 커버하는지, (2) 노선도 SVG 선택·라이선스(출처 표기·수정 허용)와 역 요소에 `st_*` id를 붙이는 방법.
  - 호출 한도: 서울시 실시간 지하철 오픈API는 일반 인증키로 하루 1,000건까지다(열린데이터광장 이용안내 · FAQ, 2026-12-02 확인). 활용 갤러리(활용사례)에 실제로 접속되는 서비스 주소를 등록해 승인받으면 풀린다(GitHub 저장소 링크는 심사 대상이 아님). 역 수 × 갱신 횟수를 이 안에 맞추거나 등록해야 한다.
- Phase 2 공통: `LiveApiAdapter`(localStorage 5분 TTL 또는 GCP Functions 프록시) + 렌더러 추가로 `cctv-count` · `bike-stock` · `gas-sniper` · `weather-live`(명세 §6). CCTV 스냅샷은 저장하지 않고 덮어쓴다(이용 조건). `SpotNode.svgX/svgY`는 지도형 렌더러 전용이라 Phase 2에서 렌더러별 좌표로 일반화해야 한다.
- `hotspot` 확장 여지: 수집을 `citydata` 전체로 바꾸면 같은 121곳으로 도로 속도·기온·미세먼지 같은 다른 지표 룰도 만들 수 있다.
- Phase 3: LLM은 룰 명확화와 검증된 API 레지스트리 안에서의 선택만 한다. **수치는 LLM이 만들지 않는다** — 실제 API 호출과 결정론적 파싱 코드가 `metricValue`를 만든다(명세 §7). LLM 제공자는 아직 정하지 않았다.
