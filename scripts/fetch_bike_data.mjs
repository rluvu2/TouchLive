// 따릉이 실시간 대여소 수집 — bike-stock(서울 따릉이 남은 자전거 내기, 해석 결정 #27)
// 사용: node --env-file-if-exists=.env scripts/fetch_bike_data.mjs     실데이터(SEOUL_API_KEY)
//       node scripts/fetch_bike_data.mjs --sample [--force]            개발용 샘플(임의 값, 화면에 SAMPLE)
// - 서울시 공공자전거 실시간 대여정보(bikeList) — 일반 인증키로 한 번에 1,000곳, 약 2,700곳을 3번에 받는다(2026-12-10 실측 2,746곳).
// - 응답에 기준 시각이 없다 → 받은 시각(KST, 분 단위)을 updatedAt으로 쓴다(실시간 대여정보라 받은 때가 곧 기준이다).
// - 키 없음 · API 오류 · 검증 실패면 기존 JSON을 덮지 않는다(직전 정상 데이터 유지). 키는 로그에 남기지 않는다.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { clipName, disambiguateLabels, LABEL_NAME_MAX, mapProjector, nearestPlace, seoulTest } from './fetch_gas_data.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const BIKE_FILES = Object.freeze({
  geo: join(ROOT, 'public/assets/seoul_places.geo.json'),
  boundary: join(ROOT, 'data-src/seoul_boundary.json'),
  live: join(ROOT, 'public/data/bike_live.json'),
  meta: join(ROOT, 'public/data/bike_meta.json'),
});

const API = 'http://openapi.seoul.go.kr:8088';
export const PAGE_SIZE = 1000; // 한 요청 최대 행 수
const MAX_PAGES = 6; // 2026-12-10 2,746곳 = 3쪽 — 대여소가 늘어도 넉넉하게
const TIMEOUT_MS = 20_000;
const RETRIES = 1;
export const MIN_STATIONS = 2000; // 2026-12-10 2,746곳 — 이보다 적게 모이면 쓰지 않는다
export const MAX_BIKES = 500; // 한 대여소 거치 대수 상한(이상한 값 거르기) — 2026-12-10 최대 163대

export const BIKE_HEAD = Object.freeze({
  id: 'bike-stock',
  title: '서울 따릉이 남은 자전거 내기',
  rendererType: 'svg_map_crop',
  attribution: '서울특별시 공공자전거 실시간 대여정보(서울열린데이터광장) · 서울 경계: 통계청 센서스용 행정구역경계',
});

/** @typedef {{ data: Record<string, any>, meta: Record<string, any> }} Outputs */
/** @typedef {{ project: (lat: number, lon: number) => [number, number], inSeoul: (x: number, y: number) => boolean, places: { name: string, x: number, y: number }[] }} NodeContext */

/** @param {unknown} v */
const toInt = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
  return Number.isInteger(n) ? n : null;
};
/** @param {unknown} s */
const isKstIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/.test(s);
/** @param {number} n */
const pad = (n) => String(n).padStart(2, '0');
/** @param {unknown} v */
const isCount = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_BIKES;

/** KST ISO(+09:00) @param {Date} d @param {boolean} [minute] 초를 00으로 */
export function kstIso(d, minute = false) {
  const k = new Date(d.getTime() + 9 * 3600_000);
  const sec = minute ? '00' : pad(k.getUTCSeconds());
  return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}T${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}:${sec}+09:00`;
}

// ── 이름 ─────────────────────────────────────────────────────────────
/** 대여소 이름의 앞 번호를 뗀다 — "102. 망원역 1번출구 앞" → "망원역 1번출구 앞" @param {unknown} name */
export function cleanStationName(name) {
  return String(name ?? '')
    .replace(/^\s*\d+\s*[.)]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {string} s */
const textWidth = (s) => [...s].reduce((w, ch) => w + (/[\x20-\x7E]/.test(ch) ? 0.6 : 1), 0);

/**
 * 마커 이름 — 두 줄(한 줄에 한글 7자)까지. 괄호 설명은 빼고, 윗줄은 낱말 단위로 채우고 나머지는 아랫줄에서 자른다.
 * "망원역 1번출구 앞" → "망원역 1번출구 앞"(망원역 / 1번출구 앞), 두 줄을 넘는 이름은 줄임표.
 * @param {string} name 번호를 뗀 이름
 */
export function bikeLabel(name) {
  const words = name.replace(/\([^)]*\)/g, ' ').split(' ').filter(Boolean);
  if (!words.length) return clipName(name);
  let line1 = '';
  let i = 0;
  for (; i < words.length; i++) {
    const next = line1 ? `${line1} ${words[i]}` : words[i];
    if (textWidth(next) > LABEL_NAME_MAX) break;
    line1 = next;
  }
  if (!line1) return clipName(words[0]); // 첫 낱말부터 한 줄보다 길다
  const rest = words.slice(i).join(' ');
  return rest ? `${line1} ${clipName(rest)}` : line1;
}

/** 구역 이름에 쓰는 이름 — 괄호 설명을 뺀 대여소 이름 @param {string} name */
export const placeName = (name) => name.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim() || name;

// ── 노드 ─────────────────────────────────────────────────────────────
/**
 * bikeList 한 행 → SpotNode(명세 §4). 서울 밖 · 좌표 없음 · 이상한 값이면 null.
 * metricValue = 지금 거치된 자전거 수(대), tieBreakerValue = 거치율(거치대 대비 %, API의 shared).
 * @param {Record<string, unknown>} row @param {NodeContext} ctx
 */
export function bikeNode(row, ctx) {
  const id = typeof row?.stationId === 'string' ? row.stationId.trim() : '';
  const lat = Number(row?.stationLatitude);
  const lon = Number(row?.stationLongitude);
  const bikes = toInt(row?.parkingBikeTotCnt);
  const racks = toInt(row?.rackTotCnt);
  const shared = toInt(row?.shared);
  if (!id || !Number.isFinite(lat) || !Number.isFinite(lon) || lat === 0 || lon === 0) return null;
  if (bikes === null || !isCount(bikes) || racks === null || racks <= 0 || shared === null || shared < 0) return null;
  const [mx, my] = ctx.project(lat, lon);
  if (!ctx.inSeoul(mx, my)) return null;
  const raw = String(row.stationName ?? '').trim();
  const name = cleanStationName(raw) || raw || id;
  const svgX = Math.round(mx);
  const svgY = Math.round(my);
  return {
    id,
    label: bikeLabel(name),
    subLabel: name,
    svgX,
    svgY,
    metricValue: bikes,
    metricUnit: '대',
    tieBreakerValue: shared,
    meta: { name: raw, racks, shared, zone: placeName(name), near: nearestPlace(ctx.places, svgX, svgY) },
  };
}

/**
 * 출력 두 파일의 내용. 같은 id는 처음 것만, 마커 이름이 겹치면 가른다(disambiguateLabels).
 * @param {Record<string, any>[]} nodes @param {'live' | 'sample'} source @param {string} updatedAt @param {Date} [now]
 * @returns {Outputs}
 */
export function buildBikeOutputs(nodes, source, updatedAt, now = new Date()) {
  const seen = new Set();
  const unique = nodes.filter((n) => (seen.has(n.id) ? false : (seen.add(n.id), true)));
  const sorted = disambiguateLabels(unique).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const meta = { updatedAt, source, stationCount: sorted.length, collectedAt: kstIso(now) };
  return { data: { ...BIKE_HEAD, updatedAt, nodes: sorted }, meta };
}

/**
 * 쓰기 전 스키마 검증. 문제 목록을 돌려준다(빈 배열이면 통과).
 * @param {Outputs} out
 */
export function validateBikeOutputs({ data, meta }) {
  /** @type {string[]} */
  const problems = [];
  for (const [k, v] of Object.entries(BIKE_HEAD)) if (data?.[k] !== v) problems.push(`${k} 값이 다르다`);
  if (!isKstIso(data?.updatedAt)) problems.push(`updatedAt 형식 오류: ${data?.updatedAt}`);
  const nodes = Array.isArray(data?.nodes) ? data.nodes : [];
  if (nodes.length < MIN_STATIONS) problems.push(`대여소가 ${nodes.length}곳뿐이다(최소 ${MIN_STATIONS}곳)`);
  const seen = new Set();
  for (const n of nodes) {
    const at = String(n?.id);
    if (typeof n?.id !== 'string' || !n.id) problems.push(`${at}: id 없음`);
    if (seen.has(n?.id)) problems.push(`${at}: 중복`);
    seen.add(n?.id);
    if (typeof n?.label !== 'string' || !n.label) problems.push(`${at}: label 없음`);
    if (!Number.isFinite(n?.svgX) || !Number.isFinite(n?.svgY)) problems.push(`${at}: 좌표 없음`);
    if (n?.metricUnit !== '대') problems.push(`${at}: metricUnit 오류`);
    if (!isCount(n?.metricValue)) problems.push(`${at}: metricValue 오류`);
    if (!Number.isInteger(n?.tieBreakerValue) || n.tieBreakerValue < 0) problems.push(`${at}: tieBreakerValue 오류`);
    const m = n?.meta && typeof n.meta === 'object' ? n.meta : {};
    if (!Number.isInteger(m.racks) || m.racks <= 0) problems.push(`${at}: meta.racks 오류`);
    if (m.shared !== n?.tieBreakerValue) problems.push(`${at}: meta.shared가 tieBreakerValue와 다르다`);
    for (const k of ['name', 'zone', 'near']) if (typeof m[k] !== 'string') problems.push(`${at}: meta.${k} 없음`);
  }
  if (meta?.source !== 'live' && meta?.source !== 'sample') problems.push('meta.source 오류');
  if (meta?.updatedAt !== data?.updatedAt) problems.push('meta.updatedAt이 데이터와 다르다');
  if (meta?.stationCount !== nodes.length) problems.push('meta.stationCount가 대여소 수와 다르다');
  return problems;
}

// ── 응답 ─────────────────────────────────────────────────────────────
/**
 * bikeList 응답 한 쪽 — 인증키 오류는 JSON을 요청해도 XML(<CODE>INFO-100</CODE>)로 온다(9장).
 * @param {string} text @returns {{ code: string, rows: Record<string, unknown>[] }}
 */
export function parseBikePage(text) {
  const xmlCode = /<CODE>([^<]+)<\/CODE>/.exec(text)?.[1];
  if (xmlCode) return { code: xmlCode.trim(), rows: [] };
  const j = JSON.parse(text);
  const block = j?.rentBikeStatus;
  const code = String(block?.RESULT?.CODE ?? j?.RESULT?.CODE ?? j?.CODE ?? '');
  return { code, rows: Array.isArray(block?.row) ? block.row : [] };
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
 * 개발용 샘플 — 서울 안 임의 위치 2,400곳, 임의 거치 대수. 실데이터와 같은 노드 모양이다.
 * @param {NodeContext} ctx @param {[number, number][]} ringLonLat 서울 경계(경위도)
 */
export function makeSampleNodes(ctx, ringLonLat) {
  const rnd = seededRandom('bike-stock-sample');
  const lons = ringLonLat.map((p) => p[0]);
  const lats = ringLonLat.map((p) => p[1]);
  const [lon0, lon1, lat0, lat1] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  /** @type {Record<string, any>[]} */
  const nodes = [];
  for (let i = 0; nodes.length < 2400 && i < 40000; i++) {
    const lat = lat0 + rnd() * (lat1 - lat0);
    const lon = lon0 + rnd() * (lon1 - lon0);
    const racks = 5 + Math.floor(rnd() * 16);
    const bikes = Math.floor(rnd() ** 1.6 * racks * 2.2);
    const n = nodes.length + 1;
    const node = bikeNode(
      {
        stationId: `ST-S${n}`,
        stationName: `${n}. 샘플 대여소 ${n}`,
        stationLatitude: String(lat),
        stationLongitude: String(lon),
        parkingBikeTotCnt: String(bikes),
        rackTotCnt: String(racks),
        shared: String(Math.round((bikes / racks) * 100)),
      },
      ctx,
    );
    if (node) nodes.push(node);
  }
  return nodes;
}

// ── 수집 ─────────────────────────────────────────────────────────────
/** 한 쪽(1,000곳)을 받는다 — 타임아웃, 장애면 1회 재시도. 오류 메시지에 키(URL)를 넣지 않는다. @param {string} key @param {number} page */
async function fetchPage(key, page) {
  const from = (page - 1) * PAGE_SIZE + 1;
  const url = `${API}/${encodeURIComponent(key)}/json/bikeList/${from}/${from + PAGE_SIZE - 1}/`;
  let last = '';
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await res.text();
      if (!res.ok) {
        last = `HTTP ${res.status}`;
        if (res.status < 500) break;
        continue;
      }
      return parseBikePage(text);
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(`${from}번째부터 받지 못했다 — ${last}`);
}

/** 쪽을 차례로 받는다(더 없으면 멈춘다) @param {string} key */
async function collectLive(key) {
  /** @type {Record<string, unknown>[]} */
  const rows = [];
  let pages = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { code, rows: got } = await fetchPage(key, page);
    pages++;
    if (code === 'INFO-200') break; // 해당하는 데이터가 없다 — 끝
    if (code && code !== 'INFO-000') throw new Error(`API 오류 ${code}`);
    rows.push(...got);
    if (got.length < PAGE_SIZE) break;
  }
  return { rows, pages };
}

// ── 파일 ─────────────────────────────────────────────────────────────
/** Actions에서는 경고 주석(::warning::)으로 남긴다. @param {string} msg */
function warn(msg) {
  console.warn(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : msg);
}

/** @param {string} msg */
function fail(msg) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${msg}` : msg);
  process.exitCode = 1;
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

/** 지금 데이터의 source — 없거나 읽지 못하면 null */
function currentSource() {
  try {
    return existsSync(BIKE_FILES.meta) ? JSON.parse(readFileSync(BIKE_FILES.meta, 'utf8'))?.source ?? null : null;
  } catch {
    return null;
  }
}

/** 지오 자산 · 서울 경계 → 노드를 만드는 데 필요한 것 */
function loadContext() {
  const geo = JSON.parse(readFileSync(BIKE_FILES.geo, 'utf8'));
  const boundary = JSON.parse(readFileSync(BIKE_FILES.boundary, 'utf8'));
  const project = mapProjector(geo.projection);
  /** @type {[number, number][]} */
  const ringLonLat = boundary.ring;
  const inSeoul = seoulTest(ringLonLat.map(([lon, lat]) => project(lat, lon)));
  const places = geo.places.map((/** @type {{ name: string, x: number, y: number }} */ p) => ({ name: p.name, x: p.x, y: p.y }));
  return { ctx: { project, inSeoul, places }, ringLonLat };
}

/** @param {Outputs} out */
function writeOutputs(out) {
  writeAtomic(BIKE_FILES.live, stringifyData(out.data));
  writeAtomic(BIKE_FILES.meta, `${JSON.stringify(out.meta, null, 2)}\n`);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const now = new Date();
  const { ctx, ringLonLat } = loadContext();

  if (args.has('--sample')) {
    if (currentSource() === 'live' && !args.has('--force')) {
      fail('지금 따릉이 데이터는 실데이터다. 샘플로 덮으려면 --force를 함께 준다.');
      return;
    }
    const out = buildBikeOutputs(makeSampleNodes(ctx, ringLonLat), 'sample', kstIso(now, true), now);
    const problems = validateBikeOutputs(out);
    if (problems.length) return fail(`샘플 검증 실패:\n  ${problems.slice(0, 15).join('\n  ')}`);
    writeOutputs(out);
    console.log(`샘플 따릉이 데이터(임의 값) ${out.data.nodes.length}곳을 썼다 — 화면에는 SAMPLE로 표시된다.`);
    return;
  }

  const key = (process.env.SEOUL_API_KEY ?? '').trim();
  if (!key) {
    warn('SEOUL_API_KEY가 없어 따릉이 수집을 건너뛴다. 기존 JSON을 그대로 둔다.');
    return;
  }
  const t0 = Date.now();
  let got;
  try {
    got = await collectLive(key);
  } catch (e) {
    return fail(`따릉이 수집 실패 — ${e instanceof Error ? e.message : e}. 기존 JSON을 그대로 둔다.`);
  }
  const nodes = got.rows.map((r) => bikeNode(r, ctx)).filter((n) => n !== null);
  const out = buildBikeOutputs(nodes, 'live', kstIso(now, true), now);
  const problems = validateBikeOutputs(out);
  if (problems.length) {
    return fail(`따릉이 검증 실패(${problems.length}건) — 기존 JSON을 그대로 둔다:\n  ${problems.slice(0, 15).join('\n  ')}`);
  }
  writeOutputs(out);
  const empty = out.data.nodes.filter((/** @type {{ metricValue: number }} */ n) => n.metricValue === 0).length;
  console.log(
    `따릉이 실데이터: 대여소 ${out.data.nodes.length}곳(받은 ${got.rows.length}곳 중, 빈 곳 ${empty}곳) · ${got.pages}쪽 · ` +
      `${((Date.now() - t0) / 1000).toFixed(1)}초 · 기준 ${out.data.updatedAt}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
