// @ts-check
// 오피넷 유가(서울 주유소 휘발유·경유) → public/data/gas_live.json · gas_meta.json (CLAUDE.md 9장 · 해석 결정 #24)
// - 반경 검색(aroundAll — 반경 최대 5 km, 한 번에 유종 하나)을 서울을 덮는 16곳 × 휘발유·경유 = 32번 부른다.
//   무료 키는 하루 300건이다. 반경을 더 크게 줘도 5 km로 잘린다(2026-12-02 실측).
// - 키 파라미터는 code다. 공식 문서의 certkey로 보내면 오류 없이 빈 결과만 온다. 틀린 키도 빈 결과라 빈 결과는 실패로 본다.
// - 오피넷은 카드 결제 단가를 모아 하루 6번 정해진 시각에 반영한다(FAQ: 02 · 09 · 12 · 16 · 19 · 01시).
//   그래서 반영 시각마다 한 번만 받는다(--only-new-slot). updatedAt은 그 반영 시각이다.
// - 서울 밖(경기·인천) 주유소는 뺀다 — 서울 경계(data-src/seoul_boundary.json, 통계청 2013)에서 30 m 안까지.
// - 결과는 커밋하지 않는다(.gitignore). 배포 워크플로가 Pages 배포본에만 넣는다(해석 결정 #18).
// - --state <폴더>: 배포 워크플로용. 직전 유가 데이터와 호출 장부(하루 호출 수 · 반영분별 시도 수)를 이 폴더에서 읽고 쓴다.
//   워크플로가 이 폴더를 Actions 캐시로 실행 사이에 넘긴다 — 배포된 사이트(CDN)는 최대 10분 묵은 사본을 줘서
//   새 유가 데이터가 다음 배포에 예전 것으로 되돌아갈 수 있기 때문이다. 둘 중 새것을 쓴다.
// - --sample: 키 없이 개발할 때 쓰는 샘플(서울 안 임의 위치 · 임의 가격, source "sample"). 실데이터를 덮으려면 --force도 준다.
// 사용: node --env-file-if-exists=.env scripts/fetch_gas_data.mjs [--only-new-slot] [--state <폴더>]
//       node scripts/fetch_gas_data.mjs --sample [--force]
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const GAS_FILES = Object.freeze({
  geo: resolve(ROOT, 'public/assets/seoul_places.geo.json'),
  boundary: resolve(ROOT, 'data-src/seoul_boundary.json'),
  live: resolve(ROOT, 'public/data/gas_live.json'),
  meta: resolve(ROOT, 'public/data/gas_meta.json'),
});
/** --state 폴더 안의 파일 이름 */
const STATE_NAMES = Object.freeze({ live: 'gas_live.json', meta: 'gas_meta.json', ledger: 'ledger.json' });

const API_URL = 'https://www.opinet.co.kr/api/aroundAll.do';
/** 받는 유종 — id는 meta의 가격 필드 이름, code는 오피넷 제품 코드 */
export const FUELS = Object.freeze([
  { id: 'gasoline', code: 'B027', label: '휘발유' },
  { id: 'diesel', code: 'D047', label: '경유' },
]);
const RADIUS_M = 5000;
/**
 * 서울을 덮는 조회 중심(KATEC x, y) 16곳 — 육각 격자를 돌리고 옮겨 가며 가장 적은 개수를 골랐다.
 * 서울 경계 안의 모든 점이 어느 중심에서 COVER_RADIUS_M 안이다(가장 먼 곳은 은평구 북서쪽 경계 4,914 m — tests/gasData.test.mjs가 확인한다).
 */
export const CENTERS = Object.freeze([
  [316780, 563450], [308320, 562860], [321530, 556420], [313060, 555830],
  [304600, 555230], [296130, 554640], [326280, 549380], [317810, 548790],
  [309340, 548200], [300880, 547610], [292410, 547010], [322560, 541750],
  [314090, 541160], [305620, 540570], [297160, 539980], [318830, 534130],
]);
export const COVER_RADIUS_M = 4950; // 반경 5 km 검색에 50 m 여유(경계 단순화 20 m · 좌표 변환 오차)
export const CALLS_PER_RUN = CENTERS.length * FUELS.length; // 32
const CONCURRENCY = 4;
const TIMEOUT_MS = 15_000;
const RETRIES = 1;
const OUTAGE_STREAK = 4; // 수집 중 장애로 이만큼 연달아 실패하면 나머지를 멈춘다
export const MIN_STATIONS = 300; // 서울은 약 400곳(2026-12-02) — 이보다 적게 모이면 쓰지 않는다
export const PRICE_RANGE = Object.freeze([1000, 4000]); // 리터당 원 — 밖이면 이상한 값으로 보고 버린다
export const BOUNDARY_BUFFER_M = 30; // 경계 단순화(20 m)와 좌표 오차 여유
/** 받는 반영 시각(KST). 01시 반영(18~24시 결제)은 한 시간 뒤 02시 반영(00~01시 결제)과 함께 받는다. */
export const REFRESH_HOURS = Object.freeze([2, 9, 12, 16, 19]);
export const REFRESH_DELAY_MIN = 15; // 반영 시각에서 이만큼 지난 뒤 받는다
export const MAX_ATTEMPTS_PER_SLOT = 3; // 한 반영분을 받는 시도는 이만큼까지(자동 갱신)
export const DAILY_CALL_BUDGET = 240; // 자동 갱신이 하루에 쓰는 호출 상한 — 무료 키 300건 중 나머지는 수동·개발용
export const DAILY_CALL_LIMIT = 300; // 무료 키 하루 한도 — 수동 실행도 넘지 않는다

/** 상표 코드 → 짧은 이름(마커) · 이름(결과 카드). RTO는 문서에 없는 코드다(서울 9곳, 이름으로 보아 알뜰주유소). */
export const BRANDS = Object.freeze({
  SKE: { short: 'SK', name: 'SK에너지' },
  GSC: { short: 'GS', name: 'GS칼텍스' },
  HDO: { short: '현대', name: 'HD현대오일뱅크' },
  SOL: { short: 'S-OIL', name: 'S-OIL' },
  RTE: { short: '알뜰', name: '자영알뜰' },
  RTO: { short: '알뜰', name: '알뜰주유소' },
  RTX: { short: '알뜰', name: '고속도로알뜰' },
  NHO: { short: '알뜰', name: '농협알뜰' },
  ETC: { short: '', name: '자가상표' },
  E1G: { short: 'E1', name: 'E1' },
  SKG: { short: 'SK가스', name: 'SK가스' },
});

export const GAS_HEAD = Object.freeze({
  id: 'gas-sniper',
  title: '서울 주유소 기름값 내기',
  rendererType: 'svg_map_crop',
  attribution: '유가정보: 오피넷(한국석유공사) · 서울 경계: 통계청 센서스용 행정구역경계',
});

/** @typedef {{ updatedAt: string, source: 'live' | 'sample', stationCount: number, collectedAt?: string }} GasMetaOut */
/** @typedef {{ data: Record<string, any>, meta: Record<string, any> }} Outputs */
/** 호출 장부 — rev는 시도한 커밋(GITHUB_SHA). 새 커밋이 배포되면 그 반영분 시도 수를 다시 센다. @typedef {{ day: string, calls: number, slot: string | null, attempts: number, rev?: string }} Ledger */
/** @typedef {{ id: string, name: string, brand: string, x: number, y: number, gasoline?: number, diesel?: number }} RawStation */

/** @param {unknown} v */
const toNum = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
/** @param {unknown} s */
const isKstIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/.test(s);
/** @param {number} n */
const pad = (n) => String(n).padStart(2, '0');
/** @param {unknown} v */
const isPrice = (v) => typeof v === 'number' && Number.isInteger(v) && v >= PRICE_RANGE[0] && v <= PRICE_RANGE[1];

// ── 좌표: KATEC(오피넷) → 경위도 → 지도 좌표 ──────────────────────────
// KATEC = Bessel 타원체 TM(원점 38°N 128°E, 축척 0.9999, 가산 400,000 · 600,000 m) + Tokyo 측지계.
// 측지계는 3변수 이동(towgs84 −146.43, 507.89, 681.46)으로 바꾼다. 오피넷 상세의 GS타워 주유소가 논현로 516 자리(37.5026, 127.0364)에 온다.
const D2R = Math.PI / 180;
const WGS84 = Object.freeze({ a: 6378137, f: 1 / 298.257223563 });
const BESSEL = Object.freeze({ a: 6377397.155, f: 1 / 299.1528128 });
const TOWGS84 = Object.freeze([-146.43, 507.89, 681.46]);
const KATEC = Object.freeze({ lat0: 38, lon0: 128, k0: 0.9999, x0: 400000, y0: 600000 });

/** @param {number} lat @param {number} lon @param {{ a: number, f: number }} E */
function toEcef(lat, lon, E) {
  const e2 = 2 * E.f - E.f ** 2;
  const N = E.a / Math.sqrt(1 - e2 * Math.sin(lat * D2R) ** 2);
  return [N * Math.cos(lat * D2R) * Math.cos(lon * D2R), N * Math.cos(lat * D2R) * Math.sin(lon * D2R), N * (1 - e2) * Math.sin(lat * D2R)];
}
/** @param {number[]} xyz @param {{ a: number, f: number }} E @returns {[number, number]} */
function fromEcef([x, y, z], E) {
  const e2 = 2 * E.f - E.f ** 2;
  const p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < 8; i++) {
    const N = E.a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    lat = Math.atan2(z + e2 * N * Math.sin(lat), p);
  }
  return [lat / D2R, Math.atan2(y, x) / D2R];
}
/** 자오선 호장 @param {number} phi @param {{ a: number, f: number }} E */
function meridian(phi, E) {
  const e2 = 2 * E.f - E.f ** 2;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  return (
    E.a *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi))
  );
}

/**
 * KATEC → WGS84 경위도.
 * @param {number} x @param {number} y
 * @returns {[number, number]} [위도, 경도]
 */
export function katecToWgs84(x, y) {
  const E = BESSEL;
  const e2 = 2 * E.f - E.f ** 2;
  const ep2 = e2 / (1 - e2);
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const M = meridian(KATEC.lat0 * D2R, E) + (y - KATEC.y0) / KATEC.k0;
  const mu = M / (E.a * (1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const C1 = ep2 * Math.cos(p1) ** 2;
  const T1 = Math.tan(p1) ** 2;
  const N1 = E.a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2);
  const R1 = (E.a * (1 - e2)) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5;
  const D = (x - KATEC.x0) / (N1 * KATEC.k0);
  const lat =
    p1 -
    ((N1 * Math.tan(p1)) / R1) *
      ((D * D) / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4) / 24 + ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6) / 720);
  const lon = KATEC.lon0 * D2R + (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5) / 120) / Math.cos(p1);
  const [X, Y, Z] = toEcef(lat / D2R, lon / D2R, BESSEL);
  return fromEcef([X + TOWGS84[0], Y + TOWGS84[1], Z + TOWGS84[2]], WGS84);
}

/**
 * WGS84 경위도 → KATEC(조회 중심을 고르거나 확인할 때).
 * @param {number} lat @param {number} lon
 * @returns {[number, number]}
 */
export function wgs84ToKatec(lat, lon) {
  const [X, Y, Z] = toEcef(lat, lon, WGS84);
  const [bl, bo] = fromEcef([X - TOWGS84[0], Y - TOWGS84[1], Z - TOWGS84[2]], BESSEL);
  const E = BESSEL;
  const e2 = 2 * E.f - E.f ** 2;
  const ep2 = e2 / (1 - e2);
  const phi = bl * D2R;
  const N = E.a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2;
  const C = ep2 * Math.cos(phi) ** 2;
  const A = (bo - KATEC.lon0) * D2R * Math.cos(phi);
  const x = KATEC.x0 + KATEC.k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120);
  const y =
    KATEC.y0 +
    KATEC.k0 *
      (meridian(phi, E) -
        meridian(KATEC.lat0 * D2R, E) +
        N * Math.tan(phi) * ((A * A) / 2 + ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 + ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720));
  return [x, y];
}

/**
 * 지오 자산의 투영(등장방형, 1단위 = 1 m — 해석 결정 #10)으로 경위도 → 지도 좌표.
 * @param {{ originLon: number, originLat: number, metersPerDegLon: number, metersPerDegLat: number }} p
 * @returns {(lat: number, lon: number) => [number, number]}
 */
export function mapProjector(p) {
  return (lat, lon) => [(lon - p.originLon) * p.metersPerDegLon, (p.originLat - lat) * p.metersPerDegLat];
}

// ── 서울 경계 ───────────────────────────────────────────────────────
/**
 * 지도 좌표의 점이 서울 안(경계에서 buffer m 안까지 포함)인가를 가리는 함수를 만든다.
 * @param {[number, number][]} ring 경계(지도 좌표) @param {number} [buffer]
 */
export function seoulTest(ring, buffer = BOUNDARY_BUFFER_M) {
  /** @param {number} x @param {number} y */
  const inside = (x, y) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  /** @param {number} x @param {number} y */
  const near = (x, y) => {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[(i + 1) % ring.length];
      const dx = bx - ax;
      const dy = by - ay;
      const L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      if (Math.hypot(x - (ax + t * dx), y - (ay + t * dy)) <= buffer) return true;
    }
    return false;
  };
  return (/** @type {number} */ x, /** @type {number} */ y) => inside(x, y) || near(x, y);
}

// ── 이름 ─────────────────────────────────────────────────────────────
const CORP = /\(주\)|㈜|\(유\)|\(합\)|\(사\)|\(재\)|주식회사|유한책임회사|유한회사|합자회사|합명회사/g;
/** 주유소 이름이 아니라 법인·정유사 이름으로 보이는 조각 */
const COMPANY = /^(?:HD)?현대오일뱅크|^지에스칼텍스|^GS칼텍스|^SK에너지|^에스케이|^에쓰오일|^S-?OIL$|(?:에너지|석유|유업|상사|산업|유통|개발|유화|넷|오일|직영)$/i;
/** 이 말만으로는 구별이 안 되는 상표 말 — 뒤에 지점 이름이 따라오면 그것을 쓴다(예: "구도일주유소 동천" → "동천") */
const GENERIC = /^(?:구도일|에너지플러스|오일뱅크)$/;

/**
 * 마커에 쓸 짧은 이름 — 법인·정유사 이름과 끝의 "주유소"를 뗀다.
 * "HD현대오일뱅크㈜직영 남서울셀프주유소" → "남서울셀프", "(주)태영 구도일주유소 한인" → "한인", "SK서광주유소" → "SK서광".
 * @param {string} name 오피넷 상호
 */
export function shortStationName(name) {
  let s = String(name).replace(CORP, ' ');
  const inner = /\(([^()]*(?:주유소|셀프)[^()]*)\)/.exec(s);
  if (inner) s = inner[1]; // "대득에너지(금천셀프주유소)" — 괄호 안이 주유소 이름
  s = s
    .replace(/\s\([^()]*\)/g, ' ') // "한영주유소 (한화)" 같은 덧붙임은 뺀다
    .replace(/[()[\]]/g, ''); // 낱말 안 괄호는 풀어 붙인다: "터미널(고속)주유소" → "터미널고속주유소"
  const tokens = s
    .split(/\s+/)
    .map((t) => t.split('/')[0]) // "의정부IC주유소/장암충전소" → 앞쪽
    .filter((t) => t && t !== '직영');
  if (!tokens.length) return String(name).trim();
  const strip = (/** @type {string} */ t) => {
    let x = t.replace(/(?:주유소|충전소|지점)$/, '');
    if (x.length > 3) x = x.replace(/^(?:구도일주유소|에너지플러스허브|에너지플러스)/, ''); // 앞에 붙은 상표 말
    return x.length >= 2 ? x : t;
  };
  const find = (/** @type {RegExp} */ re) => tokens.findIndex((t) => re.test(t));
  // 주유소 이름 조각을 찾는다 — "주유소"가 든 조각, 없으면 셀프, 그다음 지점·충전소
  let i = find(/주유소/);
  if (i < 0) i = find(/셀프|self/i);
  if (i < 0) i = find(/지점|충전소/);
  if (i < 0) {
    // 그런 조각이 없으면 법인 이름이 아닌 마지막 조각(모두 법인 이름 같으면 첫 조각)
    const named = tokens.map((t, k) => (COMPANY.test(t) ? -1 : k)).filter((k) => k >= 0);
    i = named.length ? named[named.length - 1] : 0;
  }
  if (/^(?:주유소|충전소)$/.test(tokens[i]) && i > 0) i -= 1; // "장삼 쌍둥이 주유소" → "쌍둥이"
  let short = strip(tokens[i]);
  const rest = tokens.slice(i + 1).filter((t) => !COMPANY.test(t));
  if (GENERIC.test(short) && rest.length) short = strip(rest[0]);
  else if (/^(?:셀프|self)$/i.test(short) && i > 0) short = `${tokens[i - 1]}${short}`; // "오일프러스 셀프" → "오일프러스셀프"
  return short.replace(/직영$/, '') || String(name).trim();
}

/** 마커 이름 한 줄(15px 굵게, 너비 122px)에 들어가는 글자 수 — 한글 1, 영문·숫자 0.6으로 센다. 상표는 윗줄로 넘어가도 된다 */
export const LABEL_NAME_MAX = 7;

/**
 * 이름이 마커 한 줄보다 길면 줄임표로 자른다("에스에스오토셀프" → "에스에스오토…"). 두 줄을 넘으면 마커가 겹친다.
 * @param {string} s @param {number} [max]
 */
export function clipName(s, max = LABEL_NAME_MAX) {
  const width = (/** @type {string} */ ch) => (/[\x20-\x7E]/.test(ch) ? 0.6 : 1);
  const chars = [...s];
  if (chars.reduce((w, ch) => w + width(ch), 0) <= max) return s;
  let w = 1; // 줄임표 자리
  let out = '';
  for (const ch of chars) {
    if (w + width(ch) > max) break;
    w += width(ch);
    out += ch;
  }
  return `${out}…`;
}

/**
 * 마커 이름 — "SK 서광"처럼 상표 + 짧은 이름. 이름이 이미 상표로 시작하거나 자가상표면 상표를 붙이지 않는다.
 * @param {string} name @param {string} brand 상표 코드
 */
export function stationLabel(name, brand) {
  const short = clipName(shortStationName(name));
  const b = /** @type {Record<string, { short: string }>} */ (BRANDS)[brand]?.short ?? '';
  if (!b) return short;
  if (short.toUpperCase() === b.toUpperCase()) return `${short}주유소`; // "현대주유소" — 상표만 남지 않게
  if (short.toUpperCase().startsWith(b.toUpperCase())) return short;
  return `${b} ${short}`;
}

// ── 응답 → 노드 ──────────────────────────────────────────────────────
/**
 * aroundAll 응답 본문 → 주유소 목록. JSON이 아니거나 RESULT.OIL이 없으면 null(형식 오류).
 * @param {string} text
 * @returns {Record<string, any>[] | null}
 */
export function parseAround(text) {
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const list = body?.RESULT?.OIL;
  return Array.isArray(list) ? list : null;
}

/**
 * 응답들을 주유소 하나씩으로 모은다(원이 겹쳐 같은 주유소가 여러 번 온다). 가격은 유종별로 채운다.
 * @param {{ fuel: string, list: Record<string, any>[] }[]} responses
 * @returns {Map<string, RawStation>}
 */
export function mergeResponses(responses) {
  /** @type {Map<string, RawStation>} */
  const byId = new Map();
  for (const { fuel, list } of responses) {
    for (const o of list) {
      const id = String(o.UNI_ID ?? '').trim();
      const x = toNum(o.GIS_X_COOR);
      const y = toNum(o.GIS_Y_COOR);
      if (!id || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      const s = byId.get(id) ?? { id, name: String(o.OS_NM ?? '').trim(), brand: String(o.POLL_DIV_CD ?? o.POLL_DIV_CO ?? '').trim(), x, y };
      const price = toNum(o.PRICE);
      if (isPrice(price) && /** @type {Record<string, any>} */ (s)[fuel] === undefined) /** @type {Record<string, any>} */ (s)[fuel] = price;
      byId.set(id, s);
    }
  }
  return byId;
}

/**
 * 가장 가까운 서울 주요 장소 이름(구역 이름 "○○ 일대"에 쓴다).
 * @param {{ name: string, x: number, y: number }[]} places @param {number} x @param {number} y
 */
export function nearestPlace(places, x, y) {
  let best = places[0];
  let bd = Infinity;
  for (const p of places) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best?.name ?? '';
}

/**
 * 주유소 → SpotNode(명세 §4). 서울 밖이거나 가격이 하나도 없으면 null.
 * metricValue는 휘발유 가격(없으면 경유) — 게임이 판마다 뽑은 유종으로 다시 채운다.
 * @param {RawStation} s
 * @param {{ project: (lat: number, lon: number) => [number, number], inSeoul: (x: number, y: number) => boolean, places: { name: string, x: number, y: number }[] }} ctx
 */
export function stationNode(s, ctx) {
  const gasoline = s.gasoline ?? null;
  const diesel = s.diesel ?? null;
  if (gasoline === null && diesel === null) return null;
  const [lat, lon] = katecToWgs84(s.x, s.y);
  const [mx, my] = ctx.project(lat, lon);
  if (!ctx.inSeoul(mx, my)) return null;
  const svgX = Math.round(mx);
  const svgY = Math.round(my);
  return {
    id: s.id,
    label: stationLabel(s.name, s.brand),
    subLabel: /** @type {Record<string, { name: string }>} */ (BRANDS)[s.brand]?.name ?? s.brand,
    svgX,
    svgY,
    metricValue: gasoline ?? diesel,
    metricUnit: '원',
    meta: { name: s.name, brand: s.brand, gasoline, diesel, near: nearestPlace(ctx.places, svgX, svgY) },
  };
}

const LABEL_CLASH_M = 6000; // 이름이 같은 주유소가 이보다 가까우면 한 구역에 같이 나올 수 있다
const CIRCLED = '①②③④⑤⑥⑦⑧⑨';

/**
 * 같은 마커 이름이 가까이 있으면(한 구역에 같이 나올 수 있으면) ①② …를 붙여 가른다 — 서쪽부터.
 * @param {Record<string, any>[]} nodes
 * @returns {Record<string, any>[]}
 */
export function disambiguateLabels(nodes) {
  /** @type {Map<string, Record<string, any>[]>} */
  const groups = new Map();
  for (const n of nodes) groups.set(n.label, [...(groups.get(n.label) ?? []), n]);
  /** @type {Map<string, string>} */
  const rename = new Map();
  for (const [label, list] of groups) {
    if (list.length < 2) continue;
    const close = list.some((a, i) => list.some((b, j) => j > i && Math.hypot(a.svgX - b.svgX, a.svgY - b.svgY) < LABEL_CLASH_M));
    if (!close) continue;
    [...list].sort((a, b) => a.svgX - b.svgX || (a.id < b.id ? -1 : 1)).forEach((n, k) => rename.set(n.id, `${label}${CIRCLED[k] ?? k + 1}`));
  }
  return nodes.map((n) => (rename.has(n.id) ? { ...n, label: rename.get(n.id) } : n));
}

/**
 * 출력 두 파일의 내용. 마커 이름이 겹치면 가른다(disambiguateLabels).
 * @param {Record<string, any>[]} nodes @param {'live' | 'sample'} source @param {string} updatedAt 반영 시각 @param {Date} [now]
 * @returns {Outputs}
 */
export function buildGasOutputs(nodes, source, updatedAt, now = new Date()) {
  const sorted = disambiguateLabels(nodes).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  /** @type {GasMetaOut} */
  const meta = { updatedAt, source, stationCount: sorted.length, collectedAt: kstIso(now) };
  return { data: { ...GAS_HEAD, updatedAt, nodes: sorted }, meta };
}

/**
 * 쓰기 전 스키마 검증. 문제 목록을 돌려준다(빈 배열이면 통과).
 * @param {Outputs} out
 */
export function validateGasOutputs({ data, meta }) {
  /** @type {string[]} */
  const problems = [];
  for (const [k, v] of Object.entries(GAS_HEAD)) if (data?.[k] !== v) problems.push(`${k} 값이 다르다`);
  if (!isKstIso(data?.updatedAt)) problems.push(`updatedAt 형식 오류: ${data?.updatedAt}`);
  const nodes = Array.isArray(data?.nodes) ? data.nodes : [];
  if (nodes.length < MIN_STATIONS) problems.push(`주유소가 ${nodes.length}곳뿐이다(최소 ${MIN_STATIONS}곳)`);
  const seen = new Set();
  for (const n of nodes) {
    const at = String(n?.id);
    if (typeof n?.id !== 'string' || !n.id) problems.push(`${at}: id 없음`);
    if (seen.has(n?.id)) problems.push(`${at}: 중복`);
    seen.add(n?.id);
    if (typeof n?.label !== 'string' || !n.label) problems.push(`${at}: label 없음`);
    if (!Number.isFinite(n?.svgX) || !Number.isFinite(n?.svgY)) problems.push(`${at}: 좌표 없음`);
    if (n?.metricUnit !== '원') problems.push(`${at}: metricUnit 오류`);
    if (!isPrice(n?.metricValue)) problems.push(`${at}: metricValue 오류`);
    const m = n?.meta && typeof n.meta === 'object' ? n.meta : {};
    for (const f of FUELS) if (!(f.id in m) || (m[f.id] !== null && !isPrice(m[f.id]))) problems.push(`${at}: ${f.label} 가격 오류`);
    if (FUELS.every((f) => m[f.id] === null)) problems.push(`${at}: 가격이 하나도 없다`);
    for (const k of ['name', 'brand', 'near']) if (typeof m[k] !== 'string') problems.push(`${at}: meta.${k} 없음`);
  }
  if (meta?.source !== 'live' && meta?.source !== 'sample') problems.push('meta.source 오류');
  if (meta?.updatedAt !== data?.updatedAt) problems.push('meta.updatedAt이 데이터와 다르다');
  if (meta?.stationCount !== nodes.length) problems.push('meta.stationCount가 주유소 수와 다르다');
  return problems;
}

// ── 반영 시각 · 호출 장부 ─────────────────────────────────────────────
/** KST 시각을 ISO(+09:00)로 @param {Date} d */
function kstIso(d) {
  const k = new Date(d.getTime() + 9 * 3600_000);
  return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}T${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}:${pad(k.getUTCSeconds())}+09:00`;
}

/** KST 날짜 "YYYY-MM-DD" @param {Date} [now] */
export function kstDay(now = new Date()) {
  return kstIso(now).slice(0, 10);
}

/**
 * 지금 받을 오피넷 반영분 — 반영 시각(REFRESH_HOURS) + REFRESH_DELAY_MIN이 지난 가장 최근 반영 시각(KST ISO).
 * 12:14면 09:00, 12:15부터 12:00, 01:30이면 전날 19:00이다.
 * @param {Date} [now]
 */
export function latestSlot(now = new Date()) {
  const k = new Date(now.getTime() + 9 * 3600_000 - REFRESH_DELAY_MIN * 60_000);
  let day = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate());
  const passed = REFRESH_HOURS.filter((h) => h <= k.getUTCHours());
  let hour = passed.at(-1);
  if (hour === undefined) {
    day -= 86_400_000;
    hour = /** @type {number} */ (REFRESH_HOURS.at(-1));
  }
  const d = new Date(day);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(hour)}:00:00+09:00`;
}

/**
 * 자동 갱신에서 다시 받아야 하는가 — 저장된 데이터가 지금 받을 반영분보다 이르면 받는다(같은 반영분은 두 번 받지 않는다).
 * @param {unknown} storedIso 저장된 updatedAt @param {Date} [now]
 */
export function needsGasRefresh(storedIso, now = new Date()) {
  if (!isKstIso(storedIso)) return true;
  return Date.parse(String(storedIso)) < Date.parse(latestSlot(now));
}

/**
 * 이 반영분을 지금 커밋으로 몇 번 시도했나 — 커밋이 바뀌면(고친 코드가 배포되면) 0부터 다시 센다.
 * @param {Ledger | null} ledger @param {string} slot @param {string} [rev]
 */
const triesFor = (ledger, slot, rev = '') => (ledger?.slot === slot && (ledger.rev ?? '') === rev ? ledger.attempts : 0);

/**
 * 이번에 받아도 되는가 — 반영분마다 시도 수, 하루 호출 수를 본다(장부가 없으면 처음).
 * force(수동 갱신)는 시도 수를 보지 않고 하루 한도(DAILY_CALL_LIMIT)만 본다. rev는 지금 커밋(GITHUB_SHA).
 * @param {Ledger | null} ledger @param {string} slot @param {{ now?: Date, force?: boolean, rev?: string }} [o]
 */
export function canAttempt(ledger, slot, o = {}) {
  const day = kstDay(o.now);
  const used = ledger?.day === day ? ledger.calls : 0;
  const tries = triesFor(ledger, slot, o.rev);
  const cap = o.force ? DAILY_CALL_LIMIT : DAILY_CALL_BUDGET;
  if (!o.force && tries >= MAX_ATTEMPTS_PER_SLOT) return { ok: false, why: `이번 반영분(${slot})은 이미 ${tries}번 시도했다 — 다음 반영 시각에 다시 받는다` };
  if (used + CALLS_PER_RUN > cap) return { ok: false, why: `오늘(${day}) 쓴 호출 ${used}건에 ${CALLS_PER_RUN}건을 더하면 ${cap}건을 넘는다` };
  return { ok: true, why: '' };
}

/**
 * 장부에 시도 한 번과 호출 수를 적는다(날이 바뀌면 호출 수를 0부터, 커밋이 바뀌면 시도 수를 0부터).
 * @param {Ledger | null} ledger @param {string} slot @param {number} calls @param {{ now?: Date, attempt?: boolean, rev?: string }} [o]
 * @returns {Ledger}
 */
export function recordLedger(ledger, slot, calls, o = {}) {
  const day = kstDay(o.now);
  const base = ledger?.day === day ? ledger.calls : 0;
  return { day, calls: base + calls, slot, attempts: triesFor(ledger, slot, o.rev) + (o.attempt ? 1 : 0), rev: o.rev ?? '' };
}

/** 오피넷 키 모양 — 영문·숫자 10자(2026-12-02 발급 키). 오피넷이 키 형식을 바꾸면 여기를 고친다 */
export const OPINET_KEY_PATTERN = /^[A-Za-z0-9]{10}$/;

/**
 * 키 모양 — 값은 어디에도 남기지 않고 모양만 말한다.
 * @param {string} key
 */
export function keyShape(key) {
  if (OPINET_KEY_PATTERN.test(key)) return '영문·숫자 10자(정상 모양)';
  return `정상 모양이 아니다(${key.length}자${/[^A-Za-z0-9]/.test(key) ? ', 영문·숫자 아닌 글자 있음' : ''} — 따옴표나 "OPINET_API_KEY=" 없이 키 값만 넣는다)`;
}

// ── 샘플(임의 값) ─────────────────────────────────────────────────────
/** 문자열로 고정한 난수 @param {string} str */
function seededRandom(str) {
  let h = 2166136261;
  for (const ch of str) {
    h ^= /** @type {number} */ (ch.codePointAt(0));
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 개발용 샘플 — 서울 안 임의 위치 400곳, 임의 상표·가격. 실데이터와 같은 노드 모양이다.
 * @param {{ project: (lat: number, lon: number) => [number, number], inSeoul: (x: number, y: number) => boolean, places: { name: string, x: number, y: number }[] }} ctx
 * @param {[number, number][]} ringLonLat 서울 경계(경위도)
 */
export function makeSampleNodes(ctx, ringLonLat) {
  const rnd = seededRandom('gas-sniper-sample');
  const lons = ringLonLat.map((p) => p[0]);
  const lats = ringLonLat.map((p) => p[1]);
  const brands = ['SKE', 'GSC', 'HDO', 'SOL', 'RTO', 'ETC'];
  /** @type {Record<string, any>[]} */
  const nodes = [];
  for (let i = 0; nodes.length < 400 && i < 20000; i++) {
    const lat = Math.min(...lats) + rnd() * (Math.max(...lats) - Math.min(...lats));
    const lon = Math.min(...lons) + rnd() * (Math.max(...lons) - Math.min(...lons));
    const [mx, my] = ctx.project(lat, lon);
    if (!ctx.inSeoul(mx, my)) continue;
    const brand = brands[Math.floor(rnd() * brands.length)];
    const gasoline = Math.round(1780 + rnd() ** 2 * 520);
    const diesel = Math.round(gasoline - 60 + rnd() * 90);
    const n = nodes.length + 1;
    const svgX = Math.round(mx);
    const svgY = Math.round(my);
    nodes.push({
      id: `S${String(n).padStart(7, '0')}`,
      label: stationLabel(`샘플${n}주유소`, brand),
      subLabel: /** @type {Record<string, { name: string }>} */ (BRANDS)[brand].name,
      svgX,
      svgY,
      metricValue: gasoline,
      metricUnit: '원',
      meta: { name: `샘플${n}주유소`, brand, gasoline, diesel, near: nearestPlace(ctx.places, svgX, svgY) },
    });
  }
  return nodes;
}

// ── 수집 ─────────────────────────────────────────────────────────────
/**
 * API 장애(응답 없음·연결 실패·서버 오류)로 보이는 실패인가.
 * @param {string} error
 */
export function isOutage(error) {
  return error === '시간 초과' || /^HTTP 5\d\d$/.test(error) || /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket|network/i.test(error);
}

/**
 * 조회 하나(타임아웃 + 재시도). 키는 URL에만 쓰고 어떤 로그에도 남기지 않는다.
 * 빈 결과는 실패다 — 틀린 키·한도 초과도 빈 결과로 온다(서울 16곳은 어디든 주유소가 8곳 이상 있다).
 * @param {{ center: readonly number[], fuel: { id: string, code: string } }} job @param {string} key
 * @param {{ count: number }} calls 보낸 요청 수(재시도 포함)
 * @returns {Promise<{ fuel: string, list: Record<string, any>[] | null, error: string }>}
 */
async function fetchAround(job, key, calls) {
  const qs = new URLSearchParams({ out: 'json', x: String(job.center[0]), y: String(job.center[1]), radius: String(RADIUS_M), prodcd: job.fuel.code, sort: '2', code: key });
  let error = '중단';
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    calls.count++;
    try {
      const res = await fetch(`${API_URL}?${qs}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = parseAround(await res.text());
      if (!list) throw new Error('응답 형식 오류');
      if (!list.length) return { fuel: job.fuel.id, list: null, error: '빈 결과(키 · 하루 한도를 확인한다)' };
      return { fuel: job.fuel.id, list, error: '' };
    } catch (e) {
      error = e instanceof Error ? (e.name === 'TimeoutError' ? '시간 초과' : e.message) : String(e);
      if (!isOutage(error)) break; // 형식 오류는 다시 불러도 같다
    }
  }
  return { fuel: job.fuel.id, list: null, error };
}

/**
 * 첫 조회가 빈 결과일 때 원인을 가리는 점검(키 값은 남기지 않는다). 전국 평균 API를 한 번(1건) 부르고 오피넷 홈페이지를 본다.
 * 키 모양이 맞고 홈페이지는 열리는데 API만 비면 이 서버(예: 해외 IP인 GitHub 러너)에서는 키가 통하지 않는 것이다.
 * @param {string} key
 * @returns {Promise<{ text: string, calls: number }>}
 */
async function diagnoseEmpty(key) {
  const why = (/** @type {unknown} */ e) => (e instanceof Error ? (e.name === 'TimeoutError' ? '시간 초과' : e.message) : String(e));
  const parts = [`키 모양: ${keyShape(key)}`];
  try {
    const res = await fetch(`https://www.opinet.co.kr/api/avgAllPrice.do?${new URLSearchParams({ out: 'json', code: key })}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const list = parseAround(await res.text());
    parts.push(`전국 평균 API: ${list ? `${list.length}건` : `HTTP ${res.status} 형식 오류`}`);
  } catch (e) {
    parts.push(`전국 평균 API: ${why(e)}`);
  }
  try {
    const res = await fetch('https://www.opinet.co.kr/user/main/mainView.do', { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const html = await res.text();
    parts.push(`오피넷 홈페이지: HTTP ${res.status}${html.includes('오피넷') ? '' : '(내용이 다르다)'}`);
  } catch (e) {
    parts.push(`오피넷 홈페이지: ${why(e)}`);
  }
  return { text: parts.join(' · '), calls: 1 };
}

/**
 * 16곳 × 2유종 수집. 첫 요청을 먼저 혼자 보내 키·한도·장애를 확인하고(실패하면 1~2건만 쓰고 멈춘다), 나머지는 동시에 4개씩.
 * 빈 결과(키·한도)나 연달아 장애면 남은 요청을 멈춘다.
 * outage: 첫 조회부터 장애(응답 없음·서버 오류)였다 — 자동 갱신은 경고만 남기고 다음 실행에서 다시 본다.
 * @param {string} key
 * @returns {Promise<{ responses: { fuel: string, list: Record<string, any>[] }[], calls: number, fatal: string, outage: boolean }>}
 */
async function collectLive(key) {
  const jobs = CENTERS.flatMap((center) => FUELS.map((fuel) => ({ center, fuel })));
  const calls = { count: 0 };
  const first = await fetchAround(jobs[0], key, calls);
  if (!first.list) return { responses: [], calls: calls.count, fatal: `첫 조회 실패: ${first.error}`, outage: isOutage(first.error) };
  /** @type {{ fuel: string, list: Record<string, any>[] }[]} */
  const responses = [{ fuel: first.fuel, list: first.list }];
  let fatal = '';
  let streak = 0;
  let next = 1;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < jobs.length && !fatal) {
        const r = await fetchAround(jobs[next++], key, calls);
        if (r.list) {
          streak = 0;
          responses.push({ fuel: r.fuel, list: r.list });
        } else if (!isOutage(r.error) || ++streak >= OUTAGE_STREAK) {
          fatal ||= isOutage(r.error) ? `오피넷이 ${streak}번 연달아 응답하지 않는다(${r.error})` : `조회 실패: ${r.error}`;
        }
      }
    }),
  );
  if (!fatal && responses.length < jobs.length) fatal = `${jobs.length}건 중 ${responses.length}건만 받았다`;
  return { responses, calls: calls.count, fatal, outage: false };
}

// ── 파일 ─────────────────────────────────────────────────────────────
/** Actions에서는 경고 주석(::warning::)으로 남긴다. @param {string} msg */
function warn(msg) {
  console.warn(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : msg);
}

/** 노드 하나당 한 줄 — 사람이 읽고 비교하기 쉽게. @param {Record<string, any>} data */
function stringifyData(data) {
  const { nodes, ...head } = data;
  const body = nodes.map((/** @type {unknown} */ n) => JSON.stringify(n)).join(',\n    ');
  return JSON.stringify(head, null, 2).replace(/\n}$/, `,\n  "nodes": [\n    ${body}\n  ]\n}\n`);
}

/** @param {string} file @param {string} text */
function writeAtomic(file, text) {
  JSON.parse(text);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
}

/** @param {string} file */
function readText(file) {
  try {
    return existsSync(file) ? readFileSync(file, 'utf8') : null;
  } catch {
    return null;
  }
}

/** 검증을 통과한 유가 데이터 한 벌(두 파일)을 읽는다. 없거나 틀리면 null. @param {string} liveFile @param {string} metaFile */
function readOutputs(liveFile, metaFile) {
  const live = readText(liveFile);
  const meta = readText(metaFile);
  if (live === null || meta === null) return null;
  try {
    const out = { data: JSON.parse(live), meta: JSON.parse(meta) };
    return validateGasOutputs(out).length ? null : { out, live, meta };
  } catch {
    return null;
  }
}

/** 지오 자산 · 서울 경계 → 노드를 만드는 데 필요한 것 */
function loadContext() {
  const geo = JSON.parse(readFileSync(GAS_FILES.geo, 'utf8'));
  const boundary = JSON.parse(readFileSync(GAS_FILES.boundary, 'utf8'));
  const project = mapProjector(geo.projection);
  /** @type {[number, number][]} */
  const ringLonLat = boundary.ring;
  const inSeoul = seoulTest(ringLonLat.map(([lon, lat]) => project(lat, lon)));
  const places = geo.places.map((/** @type {{ name: string, x: number, y: number }} */ p) => ({ name: p.name, x: p.x, y: p.y }));
  return { ctx: { project, inSeoul, places }, ringLonLat };
}

async function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const stateIdx = argv.indexOf('--state');
  const stateDir = stateIdx >= 0 && argv[stateIdx + 1] ? resolve(argv[stateIdx + 1]) : null;
  const statePath = (/** @type {keyof typeof STATE_NAMES} */ k) => join(/** @type {string} */ (stateDir), STATE_NAMES[k]);
  const now = new Date();

  /** @type {Ledger | null} */
  let ledger = null;
  let stateBefore = '';
  if (stateDir) {
    stateBefore = ['live', 'meta', 'ledger'].map((k) => readText(statePath(/** @type {any} */ (k))) ?? '').join('\u0000');
    try {
      ledger = JSON.parse(readText(statePath('ledger')) ?? 'null');
    } catch {
      ledger = null;
    }
    // 직전 실행이 남긴 상태와 배포된 사이트에서 받은 것 중 새것을 쓴다(CDN은 최대 10분 묵은 사본을 준다).
    const fromState = readOutputs(statePath('live'), statePath('meta'));
    const fromSite = readOutputs(GAS_FILES.live, GAS_FILES.meta);
    if (fromState && (!fromSite || Date.parse(fromState.out.data.updatedAt) > Date.parse(fromSite.out.data.updatedAt))) {
      writeAtomic(GAS_FILES.live, fromState.live);
      writeAtomic(GAS_FILES.meta, fromState.meta);
      console.log(`직전 실행이 남긴 유가 데이터(${fromState.out.data.updatedAt})를 쓴다 — 사이트: ${fromSite?.out.data.updatedAt ?? '없음'}`);
    }
  }

  try {
    await run();
  } finally {
    if (stateDir) {
      mkdirSync(stateDir, { recursive: true });
      const cur = readOutputs(GAS_FILES.live, GAS_FILES.meta);
      if (cur) {
        writeAtomic(statePath('live'), cur.live);
        writeAtomic(statePath('meta'), cur.meta);
      }
      if (ledger) writeAtomic(statePath('ledger'), `${JSON.stringify(ledger)}\n`);
      const after = ['live', 'meta', 'ledger'].map((k) => readText(statePath(/** @type {any} */ (k))) ?? '').join('\u0000');
      const changed = after !== stateBefore;
      if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `state_changed=${changed}\n`);
      console.log(`상태 폴더: ${changed ? '바뀜 — 캐시에 저장한다' : '그대로'}`);
    }
  }

  async function run() {
    const { ctx, ringLonLat } = loadContext();

    if (args.has('--sample')) {
      if (readOutputs(GAS_FILES.live, GAS_FILES.meta)?.out.meta.source === 'live' && !args.has('--force')) {
        console.error('지금 유가 데이터는 실데이터다. 샘플로 덮으려면 --force를 함께 준다.');
        process.exitCode = 1;
        return;
      }
      const out = buildGasOutputs(makeSampleNodes(ctx, ringLonLat), 'sample', latestSlot(now), now);
      const problems = validateGasOutputs(out);
      if (problems.length) {
        console.error(`샘플 검증 실패:\n  ${problems.slice(0, 15).join('\n  ')}`);
        process.exitCode = 1;
        return;
      }
      writeAtomic(GAS_FILES.live, stringifyData(out.data));
      writeAtomic(GAS_FILES.meta, `${JSON.stringify(out.meta, null, 2)}\n`);
      console.log(`샘플 유가 데이터(임의 값) ${out.data.nodes.length}곳을 썼다 — 화면에는 SAMPLE로 표시된다.`);
      return;
    }

    const key = (process.env.OPINET_API_KEY ?? '').trim();
    if (!key) {
      warn('OPINET_API_KEY가 없어 유가 수집을 건너뛴다. 기존 JSON을 그대로 둔다.');
      return;
    }

    const slot = latestSlot(now);
    const stored = readOutputs(GAS_FILES.live, GAS_FILES.meta)?.out ?? null;
    const force = !args.has('--only-new-slot');
    const rev = process.env.GITHUB_SHA ?? '';
    if (!force && stored?.meta.source === 'live' && !needsGasRefresh(stored.data.updatedAt, now)) {
      console.log(`이번 반영분(${slot})은 이미 받았다(저장 ${stored.data.updatedAt}) — 수집하지 않는다.`);
      return;
    }
    // 오피넷 키 모양이 아니면(예: Secret에 서울시 30자 키) 부르지 않는다 — 시도 수·호출 수에도 넣지 않아서
    // Secret을 고치면 다음 실행(5분 안)이 바로 받는다(2026-12-02 첫 배포 때 실제로 있었던 일).
    if (!OPINET_KEY_PATTERN.test(key)) {
      const msg = `OPINET_API_KEY가 오피넷 키 모양이 아니다 — ${keyShape(key)}. 다른 키(예: 서울시 30자 키)가 들어갔는지 본다. 부르지 않고 기존 JSON을 그대로 둔다.`;
      console.error(process.env.GITHUB_ACTIONS ? `::error::${msg}` : msg);
      process.exitCode = 1;
      return;
    }
    if (stateDir) {
      const gate = canAttempt(ledger, slot, { now, force, rev });
      if (!gate.ok) {
        warn(`유가 수집을 건너뛴다: ${gate.why}`);
        return;
      }
      // 실행이 도중에 죽어도 시도와 호출이 남도록 먼저 적는다(호출 수는 끝나면 실제 값으로 고친다).
      ledger = recordLedger(ledger, slot, CALLS_PER_RUN, { now, attempt: true, rev });
      writeAtomic(statePath('ledger'), `${JSON.stringify(ledger)}\n`);
    }

    const t0 = Date.now();
    const result = await collectLive(key);
    const { responses, fatal, outage } = result;
    let { calls } = result;
    let detail = '';
    if (fatal && !responses.length && fatal.includes('빈 결과')) {
      const d = await diagnoseEmpty(key);
      calls += d.calls;
      detail = ` · ${d.text}`;
    }
    if (ledger) ledger = { ...ledger, calls: ledger.calls - CALLS_PER_RUN + calls };
    if (fatal) {
      const msg = `유가 수집 실패(호출 ${calls}건): ${fatal}${detail} — 기존 JSON을 그대로 둔다.`;
      if (!force && outage) {
        // 자동 갱신의 첫 조회부터 장애면 경고만 남긴다 — 다음 실행에서 다시 본다(해석 결정 #22와 같다)
        warn(msg);
        return;
      }
      console.error(process.env.GITHUB_ACTIONS ? `::error::${msg}` : msg);
      process.exitCode = 1;
      return;
    }
    const stations = mergeResponses(responses);
    const nodes = [...stations.values()].flatMap((s) => {
      const n = stationNode(s, ctx);
      return n ? [n] : [];
    });
    const out = buildGasOutputs(nodes, 'live', slot, now);
    const problems = validateGasOutputs(out);
    if (problems.length) {
      console.error(`유가 검증 실패 — 기존 JSON을 그대로 둔다.\n  ${problems.slice(0, 15).join('\n  ')}`);
      process.exitCode = 1;
      return;
    }
    writeAtomic(GAS_FILES.live, stringifyData(out.data));
    writeAtomic(GAS_FILES.meta, `${JSON.stringify(out.meta, null, 2)}\n`);
    const both = nodes.filter((n) => n.meta.gasoline !== null && n.meta.diesel !== null).length;
    console.log(
      `유가 실데이터: 서울 주유소 ${nodes.length}곳(조회에 걸린 ${stations.size}곳 중, 두 유종 모두 ${both}곳) · 호출 ${calls}건 · ` +
        `${((Date.now() - t0) / 1000).toFixed(1)}초 · 반영 ${slot}${ledger ? ` · 오늘 ${ledger.calls}건` : ''}`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
