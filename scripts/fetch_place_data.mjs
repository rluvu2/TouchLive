// @ts-check
// 서울시 실시간 인구(주요 121장소) → public/data/places_live.json · meta.json (CLAUDE.md 9장)
// - 인구 구간과 함께 연령대·성별 비율도 담는다 — 두 게임(hotspot · crowd-mix)이 같은 파일을 쓴다(해석 결정 #23).
// - 결과는 커밋하지 않는다(.gitignore). 배포 워크플로가 Pages 배포본에만 넣는다(해석 결정 #18).
// - 실데이터에는 SEOUL_API_KEY가 필요하다. 공개 sample 키는 어떤 장소를 요청해도 광화문·덕수궁만 돌려줘서 쓰지 않는다.
// - 응답의 장소 코드가 요청과 같은지 확인하고, 검증을 통과해야만 쓴다. 키 없음·API 오류·검증 실패면 기존 JSON을 그대로 둔다.
// - --sample: 키 없이 개발할 때 쓰는 샘플(임의 값, source "sample")을 만든다. 실데이터를 덮으려면 --force도 준다.
// - --only-new-slot: 자동 갱신(GAS 트리거)·push용. 한 곳만 먼저 받아 원천 기준 시각이 저장된 데이터(워크플로에서는 배포된 사이트에서 받은 것)보다
//   새 5분 구간에 들어섰을 때만 121곳을 받는다. 실행이 몰리거나 겹쳐도 같은 구간을 두 번 받거나 배포하지 않는다.
//   확인용 요청이 API 장애(시간 초과·연결 실패·서버 오류)면 경고만 하고 끝낸다(종료 코드 0 — 다음 실행에서 다시 본다).
// - 121곳을 받는 중에 장애로 연달아 실패하면 나머지 요청을 멈추고 실패로 끝낸다(기존 JSON 유지).
// 사용: node --env-file-if-exists=.env scripts/fetch_place_data.mjs [--only-new-slot]
//       node scripts/fetch_place_data.mjs --sample [--force]
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const FILES = Object.freeze({
  geo: resolve(ROOT, 'public/assets/seoul_places.geo.json'),
  live: resolve(ROOT, 'public/data/places_live.json'),
  meta: resolve(ROOT, 'public/data/meta.json'),
});

const API_BASE = 'http://openapi.seoul.go.kr:8088';
const SERVICE = 'citydata_ppltn'; // 인구 블록만 온다(약 2 KB). citydata(약 150 KB)에도 같은 블록이 있다.
const CONCURRENCY = 4;
const TIMEOUT_MS = 15_000;
const RETRIES = 1;
const MIN_VALID_RATIO = 0.9; // 이보다 적게 모이면 쓰지 않는다
const REFRESH_SLOT_MIN = 5; // 데이터는 5분 구간마다 한 번 받는다 — 원천도 5분마다 갱신된다(CLAUDE.md 해석 결정 #21)
const OUTAGE_STREAK = 8; // 121곳 수집 중 API 장애로 이만큼 연달아 실패하면 나머지를 멈춘다(해석 결정 #22)

export const CARTRIDGE_HEAD = Object.freeze({
  id: 'hotspot',
  title: '서울 핫플 실시간 인구 내기',
  rendererType: 'svg_map_crop',
  attribution: '본 서비스는 서울열린데이터광장 및 공공데이터포털의 공공데이터를 활용하여 제작되었습니다.',
});
export const CONGEST_LEVELS = Object.freeze(['여유', '보통', '약간 붐빔', '붐빔']);
/** 연령대 비율 원천 필드 — 0~9세 · 10대 · 20대 · 30대 · 40대 · 50대 · 60대 · 70대 이상(meta.ageRates의 순서) */
export const AGE_FIELDS = Object.freeze(['PPLTN_RATE_0', 'PPLTN_RATE_10', 'PPLTN_RATE_20', 'PPLTN_RATE_30', 'PPLTN_RATE_40', 'PPLTN_RATE_50', 'PPLTN_RATE_60', 'PPLTN_RATE_70']);

/** @typedef {{ id: string, name: string, category: string, x: number, y: number }} PlaceRef */
/** @typedef {{ data: Record<string, any>, meta: Record<string, any> }} Outputs */

/** @param {unknown} v */
const toNum = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
/** @param {number} v @param {number} digits */
const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits;
/** @param {unknown} s */
const isKstIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/.test(s);
/** 비율(%) 값인가 @param {unknown} v */
const isRate = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;

/**
 * "2026-11-30 15:55"(KST) → "2026-11-30T15:55:00+09:00". 형식이 다르면 null.
 * @param {unknown} s
 */
export function kstToIso(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(s ?? '').trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}+09:00` : null;
}

/**
 * 자동 갱신에서 121곳을 다시 받아야 하는가 — 원천의 최신 기준 시각이 저장된 데이터보다
 * 새 구간(기본 5분)에 들어섰을 때만 받는다. 07:00이 저장돼 있으면 07:05 데이터가 나올 때부터 다시 받는다
 * (같은 구간은 두 번 받지 않는다). 저장된 시각이나 원천 시각을 알 수 없으면 받는다(안전한 쪽).
 * @param {unknown} storedIso 저장된 updatedAt @param {unknown} latestIso 원천 기준 시각 @param {number} [slotMin]
 */
export function needsRefresh(storedIso, latestIso, slotMin = REFRESH_SLOT_MIN) {
  if (!isKstIso(storedIso) || !isKstIso(latestIso)) return true;
  const slot = (/** @type {unknown} */ iso) => Math.floor(Date.parse(String(iso)) / (slotMin * 60_000));
  return slot(latestIso) > slot(storedIso);
}

/**
 * API 장애(응답 없음·연결 실패·서버 오류)로 보이는 실패인가 — fetchPlace의 error 문구로 가린다.
 * 데이터 없음·4xx·검증 실패·중단은 장애가 아니다(그 장소만의 문제이거나 우리 쪽 문제).
 * @param {string} error
 */
export function isOutage(error) {
  return error === '시간 초과' || /^HTTP 5\d\d$/.test(error) || /fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket|network/i.test(error);
}

/** Actions에서는 경고 주석(::warning::)으로 남긴다. @param {string} msg */
function warn(msg) {
  console.warn(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : msg);
}

/**
 * 응답 본문을 해석한다. 정상은 JSON이지만 인증키 오류 등은 JSON 요청에도 XML로 온다.
 * @param {string} text
 * @returns {{ row: Record<string, any> | null, code: string, message: string }}
 */
export function parseResponse(text) {
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    const code = /<CODE>\s*([^<]+?)\s*<\/CODE>/.exec(text)?.[1] ?? 'PARSE_ERROR';
    const raw = /<MESSAGE>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/MESSAGE>/.exec(text)?.[1] ?? '응답을 해석할 수 없다';
    return { row: null, code, message: raw.split('\n')[0].trim() };
  }
  const result = body?.RESULT ?? {};
  const code = String(result['RESULT.CODE'] ?? result.CODE ?? '');
  const message = String(result['RESULT.MESSAGE'] ?? result.MESSAGE ?? '');
  const list = body?.['SeoulRtd.citydata_ppltn'] ?? body?.CITYDATA?.LIVE_PPLTN_STTS;
  const row = Array.isArray(list) && list[0] && typeof list[0] === 'object' ? list[0] : null;
  return { row, code, message };
}

/**
 * 원천 행 → SpotNode(명세 §4). 요청한 장소와 다른 응답(샘플 키 함정)은 거부한다.
 * metricValue = 인구 구간 중앙값, tieBreakerValue = 중앙값 × 2030 비율(해석 결정 #6).
 * meta.ageRates(연령대 8칸) · meta.femaleRate는 crowd-mix가 쓴다. 값이 하나라도 비면 null이다(그 장소는 crowd-mix에서만 빠진다).
 * @param {PlaceRef} place
 * @param {Record<string, any>} row
 */
export function normalizeRow(place, row) {
  if (row.AREA_CD !== place.id) throw new Error(`요청과 다른 장소가 왔다(${row.AREA_CD ?? '?'} ${row.AREA_NM ?? ''})`);
  const min = toNum(row.AREA_PPLTN_MIN);
  const max = toNum(row.AREA_PPLTN_MAX);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
    throw new Error(`인구 구간이 이상하다(${row.AREA_PPLTN_MIN}~${row.AREA_PPLTN_MAX})`);
  }
  const ppltnTime = kstToIso(row.PPLTN_TIME);
  if (!ppltnTime) throw new Error(`기준 시각 형식이 다르다(${row.PPLTN_TIME})`);
  const r20 = toNum(row.PPLTN_RATE_20);
  const r30 = toNum(row.PPLTN_RATE_30);
  const rate2030 = Number.isFinite(r20) && Number.isFinite(r30) ? round(r20 + r30, 1) : null;
  const metricValue = (min + max) / 2;
  /** @type {Record<string, any>} */
  const node = {
    id: place.id,
    label: place.name,
    subLabel: place.category,
    svgX: place.x,
    svgY: place.y,
    metricValue,
    metricUnit: '명',
  };
  if (rate2030 !== null) node.tieBreakerValue = round((metricValue * rate2030) / 100, 1);
  const ages = AGE_FIELDS.map((f) => toNum(row[f]));
  const female = toNum(row.FEMALE_PPLTN_RATE);
  node.meta = {
    congestLevel: String(row.AREA_CONGEST_LVL ?? '').trim(),
    ppltnMin: min,
    ppltnMax: max,
    rate2030,
    ageRates: ages.every(isRate) ? ages.map((v) => round(v, 1)) : null,
    femaleRate: isRate(female) ? round(female, 1) : null,
    ppltnTime,
  };
  return node;
}

/**
 * 출력 두 파일의 내용. updatedAt은 장소별 기준 시각 중 가장 최근 값이다.
 * @param {Record<string, any>[]} nodes @param {'live' | 'sample'} source @param {number} placeCount
 * @returns {Outputs}
 */
export function buildOutputs(nodes, source, placeCount) {
  const updatedAt = nodes.map((n) => n.meta.ppltnTime).sort().at(-1) ?? null;
  /** @type {Record<string, number>} */
  const levelCounts = Object.fromEntries(CONGEST_LEVELS.map((l) => [l, 0]));
  for (const n of nodes) {
    const level = n.meta.congestLevel || '알 수 없음';
    levelCounts[level] = (levelCounts[level] ?? 0) + 1;
  }
  return {
    data: { ...CARTRIDGE_HEAD, updatedAt, nodes },
    meta: { updatedAt, source, placeCount, activeCount: nodes.length, levelCounts },
  };
}

/**
 * 쓰기 전 스키마 검증. 문제 목록을 돌려준다(빈 배열이면 통과).
 * @param {Outputs} out @param {Set<string>} placeIds
 */
export function validateOutputs({ data, meta }, placeIds) {
  /** @type {string[]} */
  const problems = [];
  for (const [k, v] of Object.entries(CARTRIDGE_HEAD)) if (data[k] !== v) problems.push(`${k} 값이 다르다`);
  if (!isKstIso(data.updatedAt)) problems.push(`updatedAt 형식 오류: ${data.updatedAt}`);
  const nodes = Array.isArray(data.nodes) ? data.nodes : [];
  const minNodes = Math.ceil(placeIds.size * MIN_VALID_RATIO);
  if (nodes.length < minNodes) problems.push(`유효한 장소가 ${nodes.length}곳뿐이다(최소 ${minNodes}곳)`);
  const seen = new Set();
  for (const n of nodes) {
    const at = String(n?.id);
    if (!placeIds.has(n?.id)) problems.push(`${at}: 목록에 없는 장소`);
    if (seen.has(n?.id)) problems.push(`${at}: 중복`);
    seen.add(n?.id);
    if (typeof n.label !== 'string' || !n.label) problems.push(`${at}: label 없음`);
    if (!Number.isFinite(n.svgX) || !Number.isFinite(n.svgY)) problems.push(`${at}: 좌표 없음`);
    if (!Number.isFinite(n.metricValue) || n.metricValue < 0) problems.push(`${at}: metricValue 오류`);
    if (n.tieBreakerValue !== undefined && !Number.isFinite(n.tieBreakerValue)) problems.push(`${at}: tieBreakerValue 오류`);
    if (n.metricUnit !== '명') problems.push(`${at}: metricUnit 오류`);
    if (!isKstIso(n.meta?.ppltnTime)) problems.push(`${at}: 기준 시각 오류`);
    // 비율은 장소마다 비어 있을 수 있다(null). 필드가 아예 없으면 예전 형식이라 받지 않는다 — 워크플로가 121곳을 새로 받는다.
    const m = n.meta && typeof n.meta === 'object' ? n.meta : {};
    const ages = m.ageRates;
    if (!('ageRates' in m) || (ages !== null && !(Array.isArray(ages) && ages.length === AGE_FIELDS.length && ages.every(isRate)))) {
      problems.push(`${at}: 연령대 비율 오류`);
    }
    if (!('femaleRate' in m) || (m.femaleRate !== null && !isRate(m.femaleRate))) problems.push(`${at}: 성별 비율 오류`);
  }
  if (meta.source !== 'live' && meta.source !== 'sample') problems.push('meta.source 오류');
  if (meta.updatedAt !== data.updatedAt) problems.push('meta.updatedAt이 데이터와 다르다');
  return problems;
}

// ── 샘플(임의 값) ─────────────────────────────────────────────────────
/** 분류별 샘플 인구 범위(임의). @type {Record<string, [number, number]>} */
const SAMPLE_RANGE = {
  관광특구: [15000, 90000],
  '고궁·문화유산': [2000, 50000],
  인구밀집지역: [4000, 70000],
  발달상권: [2000, 45000],
  공원: [300, 25000],
};
/** 샘플 연령대 분포의 기본 비중(AGE_FIELDS 순서, 임의) — 장소마다 흔들어 합이 100이 되게 맞춘다 */
const SAMPLE_AGE_BASE = Object.freeze([5, 7, 17, 19, 18, 15, 11, 8]);

/** 장소 id로 고정한 난수 — 같은 목록이면 매번 같은 샘플이 나온다. @param {string} str */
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
 * 개발용 샘플 노드. 실데이터와 같은 정규화(normalizeRow)를 거친다.
 * @param {PlaceRef[]} places @param {string} kstStamp "YYYY-MM-DD HH:mm"
 */
export function makeSampleNodes(places, kstStamp) {
  return places.map((p) => {
    const rnd = seededRandom(p.id);
    const [lo, hi] = SAMPLE_RANGE[p.category] ?? [500, 30000];
    const t = rnd();
    const v = Math.exp(Math.log(lo) + t * (Math.log(hi) - Math.log(lo)));
    const step = v >= 20000 ? 2000 : v >= 5000 ? 1000 : v >= 1000 ? 500 : 100;
    const min = Math.floor(v / step) * step;
    const level = t < 0.35 ? '여유' : t < 0.6 ? '보통' : t < 0.82 ? '약간 붐빔' : '붐빔';
    const weights = SAMPLE_AGE_BASE.map((w) => w * (0.4 + rnd() * 1.2));
    const total = weights.reduce((s, w) => s + w, 0);
    const female = round(36 + rnd() * 28, 1);
    return normalizeRow(p, {
      AREA_CD: p.id,
      AREA_NM: p.name,
      AREA_CONGEST_LVL: level,
      AREA_PPLTN_MIN: String(min),
      AREA_PPLTN_MAX: String(min + step),
      ...Object.fromEntries(AGE_FIELDS.map((f, i) => [f, String(round((weights[i] / total) * 100, 1))])),
      FEMALE_PPLTN_RATE: String(female),
      MALE_PPLTN_RATE: String(round(100 - female, 1)),
      PPLTN_TIME: kstStamp,
    });
  });
}

/** 지금 시각(KST, 5분 단위 내림) "YYYY-MM-DD HH:mm". @param {Date} [date] */
export function kstNowStamp(date = new Date()) {
  const k = new Date(date.getTime() + 9 * 3600_000);
  /** @param {number} n */
  const pad = (n) => String(n).padStart(2, '0');
  return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())} ${pad(k.getUTCHours())}:${pad(Math.floor(k.getUTCMinutes() / 5) * 5)}`;
}

// ── 쓰기 ─────────────────────────────────────────────────────────────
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

/** @param {Outputs} out */
function writeOutputs(out) {
  writeAtomic(FILES.live, stringifyData(out.data));
  writeAtomic(FILES.meta, `${JSON.stringify(out.meta, null, 2)}\n`);
}

/** @param {string} file */
function readJsonSafe(file) {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  } catch {
    return null;
  }
}

/**
 * @template T, R
 * @param {T[]} items @param {number} limit @param {(item: T) => Promise<R>} fn
 */
async function mapLimit(items, limit, fn) {
  /** @type {R[]} */
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * 한 곳 받기(타임아웃 + 재시도). 키는 URL에만 쓰고 어떤 로그에도 남기지 않는다.
 * fatal은 인증키 오류처럼 나머지 요청도 소용없는 경우다.
 * @param {PlaceRef} place @param {string} key @param {() => boolean} [stopped] 다른 요청이 fatal을 만났으면 true
 * @returns {Promise<{ place: PlaceRef, node: Record<string, any> | null, error: string, fatal: string }>}
 */
async function fetchPlace(place, key, stopped = () => false) {
  const url = `${API_BASE}/${encodeURIComponent(key)}/json/${SERVICE}/1/5/${encodeURIComponent(place.name)}`;
  let error = '중단';
  for (let attempt = 0; attempt <= RETRIES && !stopped(); attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { row, code, message } = parseResponse(await res.text());
      if (code === 'INFO-100') {
        const fatal = `인증키 오류(${code}): ${message}`;
        return { place, node: null, error: fatal, fatal };
      }
      if (!row) throw new Error(`데이터 없음(${code || '코드 없음'} ${message})`.trim());
      return { place, node: normalizeRow(place, row), error: '', fatal: '' };
    } catch (e) {
      error = e instanceof Error ? (e.name === 'TimeoutError' ? '시간 초과' : e.message) : String(e);
    }
  }
  return { place, node: null, error, fatal: '' };
}

/**
 * 121곳 수집(동시 요청 수 제한). 인증키 오류를 만나거나 API 장애로 연달아 실패하면 나머지 요청을 멈춘다
 * — 장애 때 요청마다 시간 초과를 기다리느라 실행이 작업 제한(10분)에 걸리지 않게(2026-12-01 19:24~20:54).
 * @param {PlaceRef[]} places @param {string} key
 */
async function collectLive(places, key) {
  let fatal = '';
  let streak = 0; // API 장애로 연달아 실패한 수(성공하면 0)
  const results = await mapLimit(places, CONCURRENCY, async (place) => {
    const r = await fetchPlace(place, key, () => fatal !== '');
    if (r.fatal) fatal = r.fatal;
    else if (r.node) streak = 0;
    else if (isOutage(r.error) && ++streak >= OUTAGE_STREAK && !fatal) fatal = `서울시 API가 ${streak}번 연달아 응답하지 않는다(${r.error})`;
    return r;
  });
  return { results, fatal };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const geo = JSON.parse(readFileSync(FILES.geo, 'utf8'));
  /** @type {PlaceRef[]} */
  const places = geo.places.map((/** @type {PlaceRef} */ { id, name, category, x, y }) => ({ id, name, category, x, y }));
  const placeIds = new Set(places.map((p) => p.id));

  if (args.has('--sample')) {
    if (readJsonSafe(FILES.meta)?.source === 'live' && !args.has('--force')) {
      console.error('지금 데이터는 실데이터다. 샘플로 덮으려면 --force를 함께 준다.');
      process.exitCode = 1;
      return;
    }
    const out = buildOutputs(makeSampleNodes(places, kstNowStamp()), 'sample', places.length);
    const problems = validateOutputs(out, placeIds);
    if (problems.length) {
      console.error(`샘플 검증 실패:\n  ${problems.join('\n  ')}`);
      process.exitCode = 1;
      return;
    }
    writeOutputs(out);
    console.log(`샘플 데이터(임의 값) ${out.data.nodes.length}곳을 썼다 — 화면에는 SAMPLE로 표시된다.`);
    return;
  }

  const key = (process.env.SEOUL_API_KEY ?? '').trim();
  if (!key || key.toLowerCase() === 'sample') {
    warn('SEOUL_API_KEY가 없어 수집을 건너뛴다. 기존 JSON을 그대로 둔다(공개 sample 키는 광화문·덕수궁 한 곳만 돌려줘서 쓰지 않는다).');
    return;
  }

  // 자동 갱신(--only-new-slot): 새 구간 데이터가 나왔는지 한 곳만 먼저 본다 — 아직이면 121곳을 부르지 않는다.
  if (args.has('--only-new-slot')) {
    const stored = readJsonSafe(FILES.meta);
    if (stored?.source === 'live') {
      let probe = await fetchPlace(places[0], key);
      // 첫 장소만의 문제일 수 있으니 장애로 보이면 한 곳 더 본다
      if (!probe.node && !probe.fatal && isOutage(probe.error)) probe = await fetchPlace(places[1], key);
      if (probe.fatal) {
        console.error(`${probe.fatal} — 기존 JSON을 그대로 둔다.`);
        process.exitCode = 1;
        return;
      }
      if (probe.node && !needsRefresh(stored.updatedAt, probe.node.meta.ppltnTime)) {
        console.log(`새 구간 데이터가 아직 없다(원천 ${probe.node.meta.ppltnTime} · 저장 ${stored.updatedAt}) — 수집하지 않는다.`);
        return;
      }
      if (!probe.node && isOutage(probe.error)) {
        warn(`서울시 API가 응답하지 않는다(확인용 ${probe.place.name}: ${probe.error}) — 이번에는 받지 않고 기존 JSON을 그대로 둔다. 다음 실행에서 다시 본다.`);
        return;
      }
      if (!probe.node) console.warn(`확인용 ${probe.place.id} ${probe.place.name} 요청 실패(${probe.error}) — 121곳을 그대로 받는다.`);
    }
  }

  const t0 = Date.now();
  const { results, fatal } = await collectLive(places, key);
  if (fatal) {
    console.error(`${fatal} — 기존 JSON을 그대로 둔다.`);
    process.exitCode = 1;
    return;
  }
  const nodes = results.flatMap((r) => (r.node ? [r.node] : []));
  for (const f of results.filter((r) => !r.node).slice(0, 20)) console.warn(`  ✗ ${f.place.id} ${f.place.name}: ${f.error}`);
  const out = buildOutputs(nodes, 'live', places.length);
  const problems = validateOutputs(out, placeIds);
  if (problems.length) {
    console.error(`검증 실패 — 기존 JSON을 그대로 둔다.\n  ${problems.slice(0, 15).join('\n  ')}`);
    process.exitCode = 1;
    return;
  }
  writeOutputs(out);
  const lv = out.meta.levelCounts;
  console.log(
    `실데이터 ${nodes.length}/${places.length}곳 (${((Date.now() - t0) / 1000).toFixed(1)}초) · 기준 ${out.data.updatedAt} · ` +
      `붐빔 ${lv['붐빔']} · 약간 붐빔 ${lv['약간 붐빔']} · 보통 ${lv['보통']} · 여유 ${lv['여유']}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
