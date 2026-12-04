# 터치! 실시간 내기 (Touch Live) — 바이브 코딩 마스터 명세서 (Final)

> **문서 목적:** 본 문서는 AI 코딩 어시스턴트(Cursor, Windsurf, Claude Code 등)와 협업하여 프로젝트를 분기별로 개발하기 위한 단일 진실 공급원(Single Source of Truth, SSOT)입니다.
> **프로젝트명:** 터치! 실시간 내기 (Touch Live)
> **슬러그(Slug):** `/touch-live`
> **핵심 콘셉트:** 조작 불가능한 대한민국 실시간 공공데이터와 멀티터치 인터랙션을 결합한 **실시간 관제센터 감성의 테이블 파티 내기 웹 게임 플랫폼**.

## 1. 확정된 기술 스택 및 분기별 진화 로드맵

초기 빌드 부담을 없애고 빠르게 플레이 가능한 버전을 배포(GitHub Pages)한 뒤, 기능 확장에 맞춰 서버리스 백엔드(GCP Cloud Functions)와 프레임워크(Next.js)로 무리 없이 이관하는 3단계 전략을 따릅니다.

| 구분 | Phase 1 (MVP: 지하철) | Phase 2 (다중 종목 확장) | Phase 3 (최종: LLM 자동 생성) | 
| ----- | ----- | ----- | ----- | 
| **프론트엔드** | **Pure HTML5 / CSS3 / Vanilla JS (ESM)** | Vanilla JS 모듈 확장 (게임별 전용 UI 렌더러 추가) | **Next.js (App Router) + TypeScript + Tailwind CSS** 이관 | 
| **호스팅 / 백엔드** | **GitHub Pages** (정적 호스팅) | GitHub Pages + **GCP Cloud Functions** (실시간 API 프록시 도입) | Next.js + **GCP Cloud Functions** (LLM 에이전트 & 실시간 API 허브) | 
| **데이터 파이프라인** | **GitHub Actions (Cron)** 주기적 JSON 생성 (`data/*.json`) | **실시간 온디맨드 API 호출**로 전환 (로컬 캐싱 + 프록시 병행) | LLM이 API 레지스트리 탐색 후 **즉시 실시간 데이터 호출 & 정규화** | 
| **핵심 산출물** | 허브 페이지 + **표준 노선도 확대 기반 지하철 인구수 내기** | CCTV 차량 카운팅, 따릉이, 주유소 유가, 기상청 등 다중 카트리지 | 자연어 입력 → 룰 자동 정제 → API 매칭 → 즉석 내기 게임 실행 | 

## 2. 이관 친화적 아키텍처 (Vanilla JS → Next.js 무중단 전환 설계)

Phase 1을 Vanilla JS로 시작하더라도 Phase 3의 Next.js + TypeScript 전환 시 코어 로직을 다시 짜지 않도록 **3계층 분리 원칙**을 엄격히 준수합니다.

1. **프레임워크 비종속 코어 엔진 (`src/engine/`):** DOM 직접 조작 코드를 최소화하고, 순수 ES Module(`.js`) + JSDoc 타입 주석으로 작성합니다.

2. **게임별 독립 UI 렌더러 (`src/renderers/`):** 게임마다 가장 어울리는 UI를 다르게 적용할 수 있도록 렌더러를 플러그인 형태로 분리합니다. (예: 지하철은 표준 SVG 노선도 크롭 렌더러, 주유소는 지도/벌집 렌더러, CCTV는 스냅샷 ROI 렌더러)

3. **데이터 어댑터 패턴 (`src/adapters/`):** Phase 1의 정적 JSON 읽기(`StaticJsonAdapter`)에서 Phase 2의 실시간 API 직접 호출(`LiveApiAdapter`)로 바꿀 때, 게임 코드는 단 한 줄도 고치지 않고 어댑터만 교체합니다.

```
[ 데이터 어댑터 계층 (Phase 1: GitHub Actions JSON → Phase 2: 실시간 API → Phase 3: LLM 에이전트) ]
                                            │
                                            ▼  (표준 GameCartridge JSON 규격)
[ 코어 게임 엔진 (프레임워크 비종속 순수 ESM) ]
  ├── 1. 멀티터치 컨트롤러 (동시 터치 2.5초 홀드 / 릴레이 턴제 토글 / PC Shift+클릭 테스트)
  ├── 2. 룰렛 & 스코어링 엔진 (랜덤 구역 + 랜덤 미션 추첨 / 카운트업 / 동점 방지 계산)
  └── 3. 게임별 전용 UI 렌더러 플러그인
        ├── MetroSvgCropRenderer  (Phase 1: 표준 서울 지하철 노선도 SVG 자동 확대)
        ├── SnapshotRoiRenderer   (Phase 2: CCTV 스냅샷 + 차량 카운팅 영역)
        ├── GridTileRenderer      (Phase 2: 주유소 / 기상청 / 따릉이 전용 보드)
        └── DynamicAutoRenderer   (Phase 3: LLM이 데이터 특성에 맞춰 자동 선택)

```

## 3. 비주얼 & 디자인 시스템: "서울 실시간 관제센터 HUD"

단순 다크 네온(Chwazi의 평면 원, Mini Metro의 미니멀리즘)과 확실히 차별화하기 위해, **실제 서울 지하철 승강장 LED 전광판과 교통 관제센터 레이더 화면**에서 영감을 받은 독자적인 비주얼 톤을 적용합니다.

* **컬러 팔레트:**

  * **배경 (Control Room Slate):** `#0B0F19` (순수 블랙 대신 깊은 미드나잇 네이비) + 미세한 그리드/도트 매트릭스 패턴

  * **라이브 상태 포인트:** `#10B981` (실시간 수신 LED 그린), `#F59E0B` (경보/카운트다운 앰버), `#EF4444` (꼴찌 당첨 레드)

  * **플레이어 터치 컬러 (최대 8인):** 고대비 사이버 텔레메트리 팔레트 (시안, 마젠타, 라임, 오렌지, 바이올렛, 골드, 코랄, 아쿠아)

* **차별화된 터치 이펙트 (No Plain Circles):**

  * 손가락이 닿는 순간 단순한 색 원이 아니라 회전하는 십자 조준선(Tactical Lock-on Reticle)과 **레이더 스캔 파동**이 펼쳐지며, 2.5초 홀드 시 조준선이 좁혀지며 `LOCKED` 상태가 됩니다.

* **타이포그래피 & HUD 요소:**

  * 숫자 카운트업과 실시간 시각 표기에는 고정폭 숫자(`tabular-nums`) 및 전광판 감성의 모노스페이스 폰트 조합을 사용합니다.

  * 상단 상태바에 `● LIVE | 10:55 갱신 | SECTOR: 강남·서초 (14개 역)` 같은 관제 텔레메트리 배지를 상시 노출합니다.

## 4. 공통 데이터 스키마 (Unified Contract)

Vanilla JS 단계에서는 JSDoc `@typedef`으로 타입을 강제하고, 추후 Next.js 전환 시 그대로 TypeScript `interface`로 변환합니다.

```
/**
 * @typedef {'svg_map_crop' | 'snapshot_roi' | 'hex_grid' | 'card_grid'} RendererType
 * @typedef {'highest' | 'lowest' | 'target_closest'} WinConditionType
 *
 * @typedef {Object} SpotNode
 * @property {string} id                 // 고유 식별자 (SVG 내 역 요소 ID와 매칭, 예: "st_gangnam")
 * @property {string} label              // 화면 표시명 (예: "강남역")
 * @property {string} [subLabel]         // 보조 정보 (예: "2호선 · 신분당선")
 * @property {number} svgX               // 표준 노선도 SVG 내부 X 좌표
 * @property {number} svgY               // 표준 노선도 SVG 내부 Y 좌표
 * @property {string} [groupColor]       // 대표 호선 색상 Hex
 * @property {number} metricValue        // 승부를 가르는 핵심 실시간 수치 (선택 전 숨김)
 * @property {string} metricUnit         // 단위 (예: "명", "%", "대", "원", "℃")
 * @property {number} [tieBreakerValue]  // 동점 방지 정밀 수치 (소수점 연령대 비율 등)
 * @property {Object} [meta]             // 결과창 추가 정보 (혼잡도 등급, 20대 비율 등)
 *
 * @typedef {Object} MapSector
 * @property {string} sectorId           // 구역 ID (예: "sector_gangnam")
 * @property {string} sectorName         // 구역명 (예: "강남 · 서초 핫플 섹터")
 * @property {{ x: number, y: number, w: number, h: number }} viewBox // 확대할 SVG 영역
 * @property {string[]} stationIds       // 해당 확대 화면에 포함되는 역 ID 목록 (항상 8~19개 유지)
 *
 * @typedef {Object} GameCartridge
 * @property {string} id
 * @property {string} title              // 예: "지하철 노선별 실시간 인구 내기"
 * @property {string} question           // 랜덤 추첨된 명확한 질문
 * @property {RendererType} rendererType
 * @property {WinConditionType} winCondition
 * @property {number} [targetValue]      // target_closest 미션일 때의 목표 수치
 * @property {MapSector} [activeSector]  // 현재 라운드에 확대 적용된 노선도 구역
 * @property {string} updatedAt          // ISO 갱신 시각
 * @property {string} attribution        // 공공데이터 출처 문구
 * @property {SpotNode[]} nodes
 */

```

## 5. Phase 1 상세 명세: 허브 & 표준 노선도 확대 지하철 내기

### 5.1 메인 허브 (`index.html`)

* **상단 전광판 라이브 티커:** `data/meta.json` 및 `data/subway_live.json`을 읽어 현재 가장 붐비는 역과 갱신 시각을 실시간 스크롤 배너로 표시합니다.

* **게임 선택 카드 그리드:**

  * `[PLAY NOW]` **지하철 노선별 실시간 인구 내기** (Phase 1 오픈)

  * `[COMING SOON]` **CCTV 차량 카운팅 / 따릉이 / 주유소 최저가 / 기상청** (Phase 2 예고)

  * `[PHASE 3 LABS]` **AI 커스텀 내기 생성기** (Phase 3 예고)

* **출처 푸터:** `"본 서비스는 서울열린데이터광장 및 공공데이터포털의 공공데이터를 활용하여 제작되었습니다."` 상시 표기.

### 5.2 표준 지하철 노선도 SVG + 20개 미만 자동 구역 확대 (Auto-Zoom Crop)

누구나 익숙하게 보는 표준 서울 지하철 노선도(오픈소스 SVG)를 그대로 사용하되, 스마트폰 화면에서 손가락이 겹치지 않도록 **'섹터 자동 확대(Viewport Cropping)'** 메커니즘을 적용합니다.

1. **사전 정의 또는 자동 클러스터링된 섹터 풀:** 전체 서울 노선도 SVG를 주요 권역별(예: 도심·종로권, 강남·서초권, 홍대·신촌·여의도권, 성수·건대·잠실권, 동북권, 서남권 등)로 분할하여 **한 화면(`viewBox`) 안에 표시되는 선택 가능 역의 개수가 항상 8개 이상 20개 미만**이 되도록 제한합니다.

2. **시네마틱 줌인 연출:** 라운드 시작 시 전체 노선도를 0.8초간 짧게 보여준 뒤, 추첨된 구역의 `viewBox`로 카메라가 빠르게 줌인하며 해당 구역의 역 노드들만 밝게 점등됩니다.

3. **유지보수 안전장치 (교집합 매칭):** 향후 API에 신설 역이 추가되더라도, 현재 SVG 안에 매칭되는 `id`가 존재하는 역만 활성화하여 파싱 에러를 원천 차단합니다.

### 5.3 더블 랜덤 룰렛 (구역 + 승부 규칙 자동 추첨)

매 판 시작 시 유저가 옵션을 고르는 번거로움을 없애고, **슬롯머신 형태의 1.5초 랜덤 룰렛**이 돌아가며 이번 판의 두 가지 조건을 자동으로 결정합니다. (원할 경우 `[🔄 구역/룰 다시 뽑기]` 버튼 1회 허용)

* **슬롯 1 (어디서?):** 20개 미만의 역이 담긴 랜덤 노선도 확대 섹터 (예: `성수 · 건대 · 잠실 섹터 - 14개 역`)

* **슬롯 2 (무슨 룰로?):** 아래 3가지 승리 조건 중 랜덤 1종 자동 배정

  1. **MAX (최다 인구):** `"지금 실시간 인구가 가장 많은 역을 찍어라!"` (가장 적은 사람 꼴찌)

  2. **MIN (최소 인구):** `"지금 가장 한산한 꿀통 역을 찾아라!"` (가장 많은 사람 꼴찌)

  3. **BLACKJACK (목표 수치 근접):** 현재 섹터 역들의 평균치 부근에서 랜덤 생성된 타깃 수치 제시 — `"지금 인구가 딱 18,400명에 가장 가까운 역은?"`

### 5.4 멀티터치 인터랙션 & 릴레이 모드 토글

* **기본 모드 (원스톱 동시 터치):**

  * 브라우저 제스처 완전 차단 (`touch-action: none`, `{ passive: false }`, `e.preventDefault()`).

  * 인원수 입력 없이 화면에 올라온 손가락 수(`TouchList.length`)대로 플레이어 자동 등록 및 고유 색상 부여.

  * 손가락을 움직이면 확대된 노선도 내에서 **가장 가까운 미점유 역으로 자석 스냅(Magnetic Snap)** 연결.

  * 손가락에 역 이름이 가리지 않도록 터치 좌표에서 `60px` 위쪽(또는 화면 안쪽 방향)에 **`[🔴 강남역 찜]`** 전광판 말풍선 표시.

  * 2인 이상이 올라온 상태에서 모든 선택이 **2.5초간 유지**되면 락온 게이지가 차오르며 진동(`navigator.vibrate`)과 함께 확정.

* **보조 모드 (릴레이/턴제 토글):**

  * 6인 이상이거나 안드로이드/iOS 다중 터치 제스처 간섭이 발생할 때를 대비해 우측 상단에 `[👆 동시 터치 / 🔄 돌아가며 찍기]` 스위치 제공.

  * 릴레이 모드에서는 플레이어가 한 명씩 역을 탭하여 잠그고 `[결과 확인]` 버튼으로 승부.

* **PC 개발용 디버그 모드:** `Shift + 클릭`으로 가상 손가락 핀을 여러 개 배치하고 드래그하여 데스크톱 환경에서도 멀티터치를 완벽히 테스트 가능.

### 5.5 실시간 데이터 파이프라인 및 동점 방지 공식

* **Phase 1 초기 파이프라인 (GitHub Actions → Static JSON):**

  * `.github/workflows/update-subway.yml` 스케줄러가 **10분\~15분 간격**으로 `서울시 실시간 도시데이터(OA-21285)` 및 `지하철 혼잡도/승하차 API`를 호출.

  * 호출 결과를 `GameCartridge` 포맷에 맞게 가공하여 `data/subway_live.json`으로 커밋 및 GitHub Pages 자동 배포.

  * CORS/HTTPS 에러 및 일일 API 호출 한도 초과를 원천 방지하고, 유저에게 `0.01초` 만에 결과 제공.

* **Phase 1.5 \~ 2 전환 (온디맨드 실시간 API 호출):**

  * 어댑터를 교체하여 클라이언트 캐싱(`localStorage` 5분 TTL) 또는 경량 GCP Cloud Functions 프록시를 통해 완전 실시간 수치 조회로 업그레이드.

* **동점 방지(Tie-Breaker) 정밀 산출식:**

  * 실시간 인구수가 구간(`MIN`\~`MAX`)으로 제공되어 동점이 발생할 경우, 소수점 첫째 자리까지 제공되는 연령대·성별 비율을 2차 정렬 기준 또는 정밀 환산 점수로 적용:
    

    $$
    \text{PrecisionScore} = \left(\frac{\text{PPLTN\_MIN} + \text{PPLTN\_MAX}}{2}\right) \times \left(\frac{\text{TARGET\_AGE\_RATE}}{100}\right)
    $$

### 5.6 결과 발표 연출 (Reveal Flow)

결과는 **손가락이 있던 자리 그대로** 보여 준다. 지도를 다시 맞추거나 순위표를 먼저 띄우지 않는다 — 각자 무엇을 골랐는지 놓치지 않고 바로 승부를 확인하게 하기 위해서다.

1. 2.5초 락온 완료 즉시 선택되지 않은 배경 노선도는 어둡게 처리되고, 플레이어들이 고른 역만 스포트라이트 점등. 지도와 마커는 고르던 자리에서 움직이지 않는다.

2. 각 플레이어의 손가락 자리(찜 말풍선이 있던 곳)에서 실시간 수치가 `0`부터 빠르게 올라가는 **LED 카운트업 애니메이션** 실행. 말풍선에는 고른 역 이름이 남는다(5명 이상이면 순위·수치만).

3. 카운트업이 끝나면 같은 말풍선에 순위(1위 면제 \~ 꼴찌 내기 당첨!)가 찍히고, 꼴찌 말풍선은 빨갛게 흔들린다.

4. 하단에 `[📋 순위표]` / `[🎲 다음 판]` 버튼 제공. `[📋 순위표]`를 누를 때만 오른쪽에 순위표가 열린다 — 최종 순위 카드와 실제 공공데이터 세부 수치(혼잡도 등급, 2030 비율, 갱신 시각), `[🎲 다음 판 (새 구역 & 새 룰)]` / `[🔁 같은 구역 재도전]` / `[🏠 메인 허브]` 버튼과 닫기(✕).

## 6. Phase 2 상세 명세: 게임별 맞춤 UI & 다중 카트리지 확장

지하철 코어 터치 엔진과 룰렛 시스템은 그대로 재사용하고, 데이터 특성에 맞는 전용 UI 렌더러만 추가하여 종목을 확장합니다.

| 카트리지 ID | 게임명 | 활용 공공 API | 전용 UI 렌더러 | 핵심 내기 포인트 | 
| ----- | ----- | ----- | ----- | ----- | 
| `cctv-count` | **CCTV 3초 동체시력** | 국토부 ITS CCTV 스냅샷 + 도로공사 VDS (또는 브라우저 ONNX YOLO-nano) | `SnapshotRoiRenderer` | 3초 노출 후 지정 구역(ROI) 내 차량 대수 근접 맞히기 + AI 바운딩 박스 검증 (스냅샷 휘발성 덮어쓰기 준수) | 
| `bike-stock` | **따릉이 잔여 배틀** | 서울시 공공자전거 실시간 대여정보 | `CardGridRenderer` / 구역 확대 지도 | 출퇴근 시간대 거치율 0% vs 200% 대여소 눈치게임 | 
| `gas-sniper` | **주유소 최저가 스나이퍼** | 오피넷(Opinet) 전국 실시간 유가 | `HexGridRenderer` (자치구 벌집) | 리터당 실시간 휘발유 가격 최저가 / 블랙잭 근접 내기 | 
| `weather-live` | **극한의 기상청** | 기상청 초단기실황 / 에어코리아 | `HexGridRenderer` (전국 주요 도시) | 실시간 기온·풍속·미세먼지 최고/최저 지역 맞히기 | 

## 7. Phase 3 상세 명세: GCP Cloud Functions + LLM 프롬프트-투-게임

사용자가 자연어로 원하는 내기 주제를 입력하면, **GCP Cloud Functions 상의 LLM 에이전트**가 실시간 공공 API를 조합해 즉석에서 `GameCartridge`를 생성하고 코어 엔진으로 게임을 시작합니다.

### 7.1 4단계 에이전트 파이프라인 (GCP Cloud Functions)

1. **의도 분석 및 룰 명확화 (Rule Clarifier):**

   * 사용자 입력: *"지금 서울에서 가장 사람이 많은 곳은 어디일까?"*

   * 모호성 제거 및 게임화 변환: *"현재 위치 기준 반경 5km 내 실시간 유동인구가 가장 많은 곳은? (후보 12곳 자동 추출)"*

2. **검증된 공공 API 레지스트리 탐색 (Tool Calling):**

   * 환각(Hallucination) 방지를 위해 사전에 검증된 공공 API 명세서(엔드포인트, 파라미터, 응답 필드)를 JSON Tool Registry로 관리.

   * LLM은 레지스트리 내에서 최적 API(`서울시 실시간 도시데이터 API`)와 필터링 파라미터(`반경 5km`)만 선택.

3. **실시간 API 호출 및 코드 기반 정규화 (Deterministic Scoring):**

   * GCP Cloud Function이 실제 공공 API를 호출하고, 결정론적 파싱 코드로 `metricValue`를 추출해 `GameCartridge` JSON으로 조립. (LLM이 임의로 숫자를 지어내는 것을 원천 차단)

4. **자동 UI 매핑 및 게임 실행:**

   * 생성된 후보 개수와 데이터 형태에 따라 `card_grid` 또는 `hex_grid` 렌더러를 자동 지정.

   * 프론트엔드에 정제된 룰 확인 카드 표시 → `[이 룰로 바로 터치 시작!]` 클릭 시 기존 코어 멀티터치 엔진 즉시 가동.

## 8. 프로젝트 폴더 구조 (Phase 1 기준 · 향후 Next.js 이관 대응)

```
touch-live/
├── .github/
│   └── workflows/
│       └── update-subway.yml     # [Phase 1] 15분마다 지하철 실시간 JSON 자동 갱신
├── docs/
│   └── TOUCH_LIVE_SPEC.md        # 본 마스터 명세서
├── public/                       # (GitHub Pages 루트 서빙)
│   ├── data/
│   │   ├── meta.json             # 마지막 갱신 시각 및 요약 티커 데이터
│   │   └── subway_live.json      # GitHub Actions가 갱신하는 실시간 역별 인구 데이터
│   └── assets/
│       └── seoul_metro.svg       # 오픈소스 표준 서울 지하철 노선도 SVG
├── scripts/
│   └── fetch_subway_data.mjs     # GitHub Actions 실행용 Node.js 공공 API 수집기
├── src/
│   ├── styles/
│   │   └── control-room.css      # 서울 관제센터 다크 HUD 테마 스타일시트
│   ├── adapters/
│   │   ├── dataAdapter.js        # 데이터 소스 추상 인터페이스
│   │   ├── staticJsonAdapter.js  # [Phase 1] data/*.json 로더
│   │   └── liveApiAdapter.js     # [Phase 2] 실시간 API / GCP Functions 프록시 로더
│   ├── engine/                   # [Next.js 이관 시 그대로 재사용하는 순수 JS 코어]
│   │   ├── touchController.js    # 동시 멀티터치, 자석 스냅, 2.5초 락온, 릴레이/PC 모드
│   │   ├── rouletteEngine.js     # 랜덤 구역(20개 미만) & 랜덤 미션 추첨기
│   │   └── scoringEngine.js      # MAX/MIN/BLACKJACK 판정 및 동점 방지 계산
│   ├── renderers/                # 게임별 독립 UI 렌더러
│   │   └── metroSvgCropRenderer.js # 표준 노선도 SVG viewBox 자동 확대 & HUD 오버레이
│   └── cartridges/
│       └── subway/
│           ├── sectors.js        # 노선도 확대 권역(8~19개 역) viewBox 정의
│           └── subwayGame.js     # 지하철 게임 진입점 및 상태 관리
├── index.html                    # 메인 아케이드 허브 페이지 (Live Ticker + 종목 선택)
└── play.html                     # 공통 게임 플레이 페이지 (?game=subway 파라미터 기반 마운트)

```

## 9. Phase 1 바이브 코딩 실행 스프린트 (AI 작업 지시 순서)

아래 순서대로 한 스프린트씩 AI에게 구현을 지시하고, 브라우저에서 직접 터치/테스트하며 다음 단계로 넘어갑니다.

* \[ \] **Sprint 1.1 (프로젝트 뼈대 & 관제센터 허브 UI):**
  `index.html`, `play.html`, `control-room.css` 생성. 실시간 티커와 종목 선택 카드, 출처 푸터가 담긴 다크 HUD 메인 허브 구현.

* \[ \] **Sprint 1.2 (GitHub Actions 데이터 수집 파이프라인 + 샘플 JSON):**
  `scripts/fetch_subway_data.mjs`와 `.github/workflows/update-subway.yml` 작성. API 키가 없어도 로컬 개발이 가능하도록 `public/data/subway_live.json` 실제 스키마 기반 데이터 세팅.

* \[ \] **Sprint 1.3 (표준 노선도 SVG 확대 렌더러 & 더블 랜덤 룰렛):**
  표준 서울 지하철 노선도 SVG를 로드하고, `sectors.js`에 정의된 20개 미만 역 구역으로 `viewBox`를 부드럽게 줌인하는 렌더러 + 구역/승부룰 랜덤 슬롯머신 연출 구현.

* \[ \] **Sprint 1.4 (멀티터치 락온 엔진 + 릴레이/PC 디버그 모드):**
  `touchController.js` 구현. 레이더 조준선 애니메이션, 자석 스냅, `60px` 오프셋 전광판 말풍선, `2.5초` 홀드 확정, 릴레이 턴제 토글 및 PC `Shift+클릭` 테스트 기능 완성.

* \[ \] **Sprint 1.5 (결과 발표 연출 & GitHub Pages 배포):**
  LED 카운트업 순위 공개, 꼴찌 당첨 연출, 동점 방지 로직 검증 후 GitHub Pages 첫 배포 완료.