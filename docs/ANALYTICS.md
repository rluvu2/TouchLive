# 측정 · 광고 — TOUCH LIVE (해석 결정 #26)

GA4 이벤트와 애드센스 광고 자리의 원본 문서다. **이벤트 이름 · 매개변수 이름은 GA4 맞춤 정의와 같아야 하므로 바꾸지 않는다.** 바꿔야 하면 GA4 정의부터 바꾸고 이 문서와 코드를 함께 고친다.

- 코드: [src/analytics/analytics.js](../src/analytics/analytics.js)(초기화 · `track` · 오류 · 페이지 숨김) · [src/analytics/webVitals.js](../src/analytics/webVitals.js)(웹 바이탈) · [src/ads/adsense.js](../src/ads/adsense.js)(허브 광고 자리) · ID는 [src/config.js](../src/config.js)
- 게임 이벤트는 [src/cartridges/mapPickGame.js](../src/cartridges/mapPickGame.js)가 `ctx.track`으로 보낸다(세 게임 공통).
- 개인정보처리방침: [privacy.html](../privacy.html) — 수집 항목 · 보관 기간이 바뀌면 함께 고친다.

## 1. 계정 · ID

| 항목 | 값 |
|---|---|
| GA4 | 계정 Studio Nathan › 속성 TOUCH LIVE(567394418) › 웹 스트림 "TOUCH LIVE 웹" · 측정 ID `G-ZJJEBD13LK` · 한국 시간 · KRW · 이벤트 보관 14개월 · 향상된 측정 켜짐 |
| BigQuery | 프로젝트 `touch-live-analytics`(결제 미연결 = 무료 샌드박스) · 데이터셋 `analytics_567394418` · 서울(`asia-northeast3`) · 매일 내보내기만(스트리밍 없음) · 샌드박스라 표는 60일 뒤 자동 삭제 |
| 애드센스 | 게시자 `ca-pub-8936246992967992` · 광고 단위 "TOUCH LIVE 허브 하단" slot `6076116771`(반응형) · 자동 광고 꺼짐 · 애드센스↔GA4 연결됨 |
| ads.txt | 루트 `rluvu2.github.io`에서 승인 · ads.txt 완료 — 이 저장소에는 두지 않는다 |
| 외부 스크립트 | 사용자가 승인한 두 개뿐(2026-12-04): `https://www.googletagmanager.com/gtag/js?id=G-ZJJEBD13LK` · `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8936246992967992`. GTM 컨테이너(GTM-PMXNVCLG) 스니펫과 web-vitals 같은 라이브러리는 쓰지 않는다 |

## 2. 언제 켜지나

`analyticsMode({ hostname, search, webdriver, stored })`가 정한다(순수 함수 — `tests/analytics.test.mjs`).

| 환경 | 판정 | 측정(gtag.js) | 광고(허브) |
|---|---|---|---|
| 배포 주소 · 사람 브라우저 | `production` | 켬 | `live` — 애드센스 |
| 로컬: localhost · 127.x · `[::1]` · `*.local` · 10.x · 192.168.x · 172.16~31.x · file:// | `local` | 끔 — 이벤트는 `console.debug`만 | `placeholder` — 점선 상자 "광고 자리 — 로컬에서는 광고를 부르지 않아요" |
| 자동화 브라우저(`navigator.webdriver === true`) | `automation` | 끔 — `console.debug`만 | `off` — 광고 자리를 없앤다 |
| `?ga_debug=1` | 위 판정 + `debug` | **어디서든 켬** + config에 `debug_mode: true` | 위 판정 그대로(디버그는 광고를 켜지 않는다) |

- 로컬이 자동화보다 먼저다. 로컬 헤드리스 점검에서는 광고 자리가 점선 상자로 보여 배치를 볼 수 있다.
- `?ga_debug=1`은 sessionStorage `touchlive:ga_debug`에 기억해 같은 탭에서 게임 주소로 넘어가도 이어진다. `?ga_debug=0`이면 지운다. 디버그가 아니면 `debug_mode` 키를 아예 넣지 않는다(`false`로 넣어도 DebugView에 잡힌다).
- **헤드리스 주의**: Edge · Chrome을 `--headless=new`와 원격 디버깅 포트만으로 띄우면 `navigator.webdriver`가 **false**다(2026-12-05 확인). 배포 주소를 헤드리스로 점검할 때는 `--enable-automation`을 붙이거나(Playwright · Puppeteer는 기본으로 붙인다), CDP `Fetch`로 구글 도메인을 가로채야 실제 측정 · 광고 노출이 생기지 않는다.
- 게임 화면(`hotspot/` · `crowd-mix/` · `gas-sniper/` · `play.html`)과 `privacy.html`에는 애드센스 코드가 없다. 여럿이 손가락을 올린 채 버티는 화면이라 오클릭이 무효 클릭이 된다. 측정(gtag.js)은 모든 페이지에서 쓴다. 예전 주소 `play.html?game=…`의 리다이렉트에서는 측정을 켜지 않는다.

## 3. 초기화 순서와 공통 값

1. `dataLayer` → `window.gtag = function () { dataLayer.push(arguments) }`(arguments 객체 그대로 — 배열로 바꾸면 동작하지 않는다)
2. `gtag('js', new Date())`
3. `gtag('set', 'user_properties', …)` — 한 번, 값이 없는 항목은 뺀다
4. `gtag('config', 'G-ZJJEBD13LK', { content_group, page_type, game_id?, debug_mode? })`
5. `pagehide` · `visibilitychange(hidden)` 리스너 하나(window 캡처) · `error` · `unhandledrejection` · 웹 바이탈 관측
6. gtag.js를 async로 넣는다 — 5의 숨김 리스너가 gtag의 언로드 전송보다 먼저 돌아 세션 요약 · 웹 바이탈이 큐에 먼저 들어간다

| 값 | 내용 |
|---|---|
| `content_group` | `hub` · `hotspot` · `crowd-mix` · `gas-sniper` · `privacy` |
| `page_type` | `hub` · `game` · `privacy` — **모든 이벤트에 붙는다** |
| `game_id` | 게임 페이지면 모든 이벤트에 붙는다 |
| user_properties | `max_touch_points`(navigator.maxTouchPoints) · `display_mode`(standalone · fullscreen · minimal-ui · browser) · `device_memory_gb`(navigator.deviceMemory) · `cpu_cores`(hardwareConcurrency) · `net_type`(connection.effectiveType) |

매개변수는 `sanitizeParams`를 거친다: `undefined` · `null` · `NaN` · `Infinity`는 빠지고 문자열은 100자(코드 포인트)에서 잘린다. 리스너는 모두 passive이고 `preventDefault`를 부르지 않는다(CLAUDE.md 7장).

## 4. 이벤트 카탈로그

`?`는 상황에 따라 빠지는 매개변수다. 모든 이벤트에 `page_type`(+ 게임이면 `game_id`)이 붙는다.

### 허브

| 이벤트 | 언제 | 매개변수 |
|---|---|---|
| `select_content` | 카드를 누를 때 | `content_type`(game · coming_soon · labs) · `content_id`(hotspot · crowd-mix · gas-sniper · subway · cctv · bike · weather · ai-labs) · `position`(덱 안에서 1부터) |
| `scroll` | 화면 아래 끝이 문서의 25 · 50 · 75%에 닿을 때 한 번씩 | `percent_scrolled`(25 · 50 · 75) — 90%는 향상된 측정이 보낸다 |
| `section_view` | 섹션의 절반이 보일 때(화면보다 긴 섹션은 화면의 절반을 채울 때) 한 번 | `section`(play · soon · labs · howto · ad) |
| `data_status` | 티커가 데이터를 읽은 뒤 | `dataset`(meta · gas_meta) · `data_source`(live · sample · none) · `data_age_min?`(받지 못하면 없음) · `data_ok` |
| `ad_slot_status` | 광고 상태를 알게 될 때 | `ad_slot`(hub_bottom) · `ad_status`(filled · unfilled · blocked · timeout) |
| `ad_slot_view` | 광고 자리가 50% 보일 때 한 번(상태를 안 뒤에) | `ad_slot` · `ad_status` |

광고 상태: `ins[data-ad-status]`가 filled · unfilled가 되면 한 번 보낸다(unfilled면 자리를 숨긴다). 스크립트가 막히면(광고 차단기 — `onerror`) blocked를 보내고 자리를 숨긴다. 10초 안에 상태가 없으면 timeout을 보내고, 그 뒤에 filled · unfilled가 오면 그것도 한 번 보낸다. 로컬 · 자동화 브라우저에서는 광고 이벤트가 없다.

### 게임 (세 게임 공통)

| 이벤트 | 언제 | 매개변수 |
|---|---|---|
| `game_ready` | 데이터를 불러온 직후(같은 때 `data_status`도) | `data_source`(live · sample — 화면의 LIVE · SAMPLE과 같은 기준) · `data_age_min` · `data_stale` · `active_places` · `stage_rotated` · `stage_w` · `stage_h` · `fullscreen_api` · `vibrate_api` · `load_ms`(performance.now) |
| `data_status` | 위와 같음 · 데이터를 못 받거나 장소가 모자라 게임을 열 수 없을 때 | `dataset`(places_live · gas_live) · `data_source` · `data_age_min?` · `data_ok` |
| `roulette_spin` | 룰렛 릴이 멈춘 뒤 | `round_index` · `round_reason`(first · next · reroll · retry) · `level_name`(구역 이름) · `win_condition`(highest · lowest · target_closest) · `round_metric?`(crowd-mix 지표 id · gas-sniper 유종) · `target_value?`(target_closest일 때만) |
| `level_start` | 선택 단계가 열릴 때 | `level_name` · `round_index` · `round_reason` · `win_condition` · `round_metric?` · `target_value?` · `place_count`(줌한 뒤 멤버 수) |
| `round_reroll` | [🔄 다시 뽑기]를 누를 때 | `round_index` · `win_condition` · `round_metric?` — 버리는 룰 |
| `level_end` | 발표가 시작될 때 | `level_name` · `round_index` · `round_reason` · `win_condition` · `round_metric?` · `place_count` · `players`(락온 인원) · `time_to_lock_ms`(선택 시작부터 락온까지) · `lock_resets`(게이지가 0이 아닌 값에서 떨어진 횟수) · `tie_count`(1차 판정값이 다른 사람과 같은 엔트리 수) · `all_tied` · `debug_pins`(PC 디버그 핀 `m:`이 있었나) · `picked_ids`(고른 장소 id, 플레이어 순서로 쉼표, 100자) · `winner_label`(공동 1위는 `/`) · `loser_label?`(공동 꼴찌는 `/`, 전원 동률이면 없음) |
| `ranks_open` · `ranks_close` | [📋 순위표]를 열 때 · ✕로 닫을 때 | `round_index` |
| `round_next` | [🎲 다음 판] | `round_index`(끝난 판) · `ui_source`(bar — 지도 하단 · panel — 순위표) |
| `round_retry` | [🔁 같은 구역 재도전] | `round_index` |
| `nav_home` | 허브로 가는 링크를 누를 때 | `ui_source`(hud · panel · fatal) · `game_phase` |
| `fullscreen_toggle` | 전체 화면 버튼 | `fullscreen_state`(on · off — 바꾸려던 상태) · `success` |
| `orientation_change` | 무대 회전 여부가 바뀔 때만 | `stage_rotated` · `stage_w` · `stage_h` |
| `wake_lock` | `<html data-wake-lock>`이 바뀔 때 상태마다 한 번 | `wake_state`(on · off · unsupported) |
| `game_session_end` | 페이지가 숨거나 닫힐 때 한 번 | `rounds_started`(다시 뽑기 제외) · `rounds_completed` · `rerolls` · `retries` · `ranks_opens` · `max_players` · `duration_sec` · `game_phase`(마지막 단계) |

- `round_index`는 1부터, 다시 뽑기일 때만 늘지 않는다. `game_phase`는 loading · overview · roulette · zoom · pick · locked · reveal · error.
- 발표 전에 공개되는 값만 보낸다: `target_value`는 질문에 이미 보이는 수다. 판정 값(`metricValue`)은 보내지 않는다(CLAUDE.md 5장).

### 모든 페이지

| 이벤트 | 언제 | 매개변수 |
|---|---|---|
| `exception` | window `error` · `unhandledrejection` · 게임을 열 수 없을 때(페이지당 최대 5개) | `description`(100자) · `fatal` · `error_source`(window · promise · app) |
| `web_vitals` | 페이지가 숨거나 닫힐 때 지표마다 한 번 | `metric_name`(LCP · CLS · INP · FCP · TTFB) · `metric_value`(ms 정수, CLS는 소수 셋째 자리) · `metric_rating`(good · needs-improvement · poor) |

웹 바이탈(라이브러리 없이 PerformanceObserver buffered): LCP는 첫 입력이나 숨김 전의 마지막 값, CLS는 세션 창(간격 1초 미만 · 창 5초 미만, 입력 직후 제외) 중 가장 큰 값, INP는 `event`(durationThreshold 40)와 `first-input`의 interactionId별 최대값에서 50개 미만이면 최대값 · 50개 이상이면 50개마다 하나씩 건너뛴 값(≈ 98퍼센타일), FCP, TTFB(`navigation.responseStart`). 등급 기준은 LCP 2500/4000ms · CLS 0.1/0.25 · INP 200/500ms · FCP 1800/3000ms · TTFB 800/1800ms(이하면 그 등급). 브라우저가 지원하지 않는 지표는 보내지 않는다(사파리는 LCP · CLS · INP가 없다).

## 5. GA4에 등록하는 정의

보고서에서 쓰려면 매개변수를 맞춤 정의로 등록한다(이름 그대로). BigQuery에는 등록과 관계없이 모든 매개변수가 들어간다.

- **맞춤 측정기준(이벤트 범위)**: `page_type` · `game_id` · `content_type` · `content_id` · `section` · `percent_scrolled` · `dataset` · `data_source` · `data_ok` · `data_stale` · `ad_slot` · `ad_status` · `stage_rotated` · `fullscreen_api` · `vibrate_api` · `round_reason` · `level_name` · `win_condition` · `round_metric` · `all_tied` · `debug_pins` · `picked_ids` · `winner_label` · `loser_label` · `ui_source` · `game_phase` · `fullscreen_state` · `success` · `wake_state` · `description` · `fatal` · `error_source` · `metric_name` · `metric_rating`. 분포를 보려면 숫자도 측정기준으로 등록한다: `players` · `round_index` · `place_count` · `max_players` · `position`
- **맞춤 측정항목(이벤트 범위)**: `data_age_min`(분) · `active_places` · `stage_w` · `stage_h` · `load_ms`(ms) · `target_value` · `place_count` · `players` · `time_to_lock_ms`(ms) · `lock_resets` · `tie_count` · `rounds_started` · `rounds_completed` · `rerolls` · `retries` · `ranks_opens` · `max_players` · `duration_sec`(초) · `metric_value`
- **맞춤 측정기준(사용자 범위)**: `max_touch_points` · `display_mode` · `device_memory_gb` · `cpu_cores` · `net_type`
- `content_group`은 GA4 기본 측정기준 '콘텐츠 그룹'으로 들어간다. `picked_ids` · `winner_label` · `loser_label` · `level_name` · `description`은 값 종류가 많아 보고서에서 '(other)'로 묶일 수 있다 — BigQuery에서 본다.

## 6. BigQuery

표: `touch-live-analytics.analytics_567394418.events_YYYYMMDD`(매일 내보내기, 60일 뒤 자동 삭제). 숫자 매개변수는 `int_value` 또는 `double_value`로, 문자열 · 참거짓은 `string_value`로 들어온다. 아래 쿼리는 최근 30일, 디버그 트래픽(`debug_mode`)과 PC 디버그 핀 판(`debug_pins`)을 뺀다.

공통 앞부분(각 쿼리 앞에 붙인다):

```sql
CREATE TEMP FUNCTION str(params ANY TYPE, k STRING) AS (
  (SELECT COALESCE(value.string_value, CAST(value.int_value AS STRING), CAST(value.double_value AS STRING)) FROM UNNEST(params) WHERE key = k)
);
CREATE TEMP FUNCTION num(params ANY TYPE, k STRING) AS (
  (SELECT COALESCE(CAST(value.int_value AS FLOAT64), value.double_value, CAST(value.float_value AS FLOAT64), SAFE_CAST(value.string_value AS FLOAT64)) FROM UNNEST(params) WHERE key = k)
);
WITH ev AS (
  SELECT PARSE_DATE('%Y%m%d', event_date) AS day, event_name, event_params AS p
  FROM `touch-live-analytics.analytics_567394418.events_*`
  WHERE _TABLE_SUFFIX >= FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE('Asia/Seoul'), INTERVAL 30 DAY))
    AND NOT EXISTS (SELECT 1 FROM UNNEST(event_params) WHERE key = 'debug_mode')
)
```

**일별 판 수**(게임별 — 시작한 판은 다시 뽑기를 뺀 `level_start`, 끝난 판은 `level_end`)

```sql
SELECT day, str(p, 'game_id') AS game_id,
  COUNTIF(event_name = 'level_start' AND str(p, 'round_reason') != 'reroll') AS rounds_started,
  COUNTIF(event_name = 'level_end' AND COALESCE(str(p, 'debug_pins'), 'false') NOT IN ('true', '1')) AS rounds_completed
FROM ev WHERE event_name IN ('level_start', 'level_end')
GROUP BY day, game_id ORDER BY day DESC, game_id;
```

**인원 분포**

```sql
SELECT str(p, 'game_id') AS game_id, CAST(num(p, 'players') AS INT64) AS players, COUNT(*) AS rounds,
  ROUND(COUNT(*) / SUM(COUNT(*)) OVER (PARTITION BY str(p, 'game_id')), 3) AS share
FROM ev WHERE event_name = 'level_end' AND COALESCE(str(p, 'debug_pins'), 'false') NOT IN ('true', '1')
GROUP BY game_id, players ORDER BY game_id, players;
```

**락온까지 걸린 시간**(인원별 중앙값 · p90, 게이지 리셋 평균)

```sql
SELECT CAST(num(p, 'players') AS INT64) AS players, COUNT(*) AS rounds,
  APPROX_QUANTILES(num(p, 'time_to_lock_ms'), 100)[OFFSET(50)] AS p50_ms,
  APPROX_QUANTILES(num(p, 'time_to_lock_ms'), 100)[OFFSET(90)] AS p90_ms,
  ROUND(AVG(num(p, 'lock_resets')), 2) AS avg_resets
FROM ev WHERE event_name = 'level_end' AND COALESCE(str(p, 'debug_pins'), 'false') NOT IN ('true', '1')
GROUP BY players ORDER BY players;
```

**많이 나온 구역**(선택 단계까지 간 구역 — 다시 뽑은 구역 포함)

```sql
SELECT str(p, 'game_id') AS game_id, str(p, 'level_name') AS level_name, COUNT(*) AS times,
  ROUND(AVG(num(p, 'place_count')), 1) AS avg_places
FROM ev WHERE event_name = 'level_start'
GROUP BY game_id, level_name ORDER BY times DESC LIMIT 30;
```

**웹 바이탈 p75**(페이지 종류별)

```sql
SELECT str(p, 'page_type') AS page_type, str(p, 'metric_name') AS metric, COUNT(*) AS samples,
  APPROX_QUANTILES(num(p, 'metric_value'), 100)[OFFSET(75)] AS p75,
  ROUND(COUNTIF(str(p, 'metric_rating') = 'good') / COUNT(*), 3) AS good_share
FROM ev WHERE event_name = 'web_vitals'
GROUP BY page_type, metric ORDER BY page_type, metric;
```

## 7. 확인하는 법

- 단위 테스트: `node --test`(`tests/analytics.test.mjs` — `analyticsMode` · `sanitizeParams` · `rateVital` · `clsFromShifts` · `inpFromDurations`).
- 로컬: 콘솔(상세 수준 Verbose)에 `[analytics] <이벤트> {…}`가 찍힌다. 구글 도메인 요청은 0건이어야 한다.
- DebugView: 배포 주소에 `?ga_debug=1`을 붙여 연 뒤 그 탭에서 게임으로 들어간다. 끝나면 `?ga_debug=0`으로 지운다(탭을 닫아도 지워진다).
- 헤드리스: 2장 '헤드리스 주의'를 따른다. 실제 GA · 애드센스로 보내지 않게 구글 도메인을 가로채 빈 응답을 준다.
