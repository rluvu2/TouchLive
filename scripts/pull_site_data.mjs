// @ts-check
// 배포된 사이트의 실시간 데이터 → public/data/*.json (CLAUDE.md 9장 · 해석 결정 #18)
// - 실시간 인구: places_live.json · meta.json(hotspot · crowd-mix)
// - 기름값: gas_live.json · gas_meta.json(gas-sniper, 해석 결정 #24) — 아직 배포되지 않았으면 경고만 한다
// - 데이터는 커밋하지 않는다. 직전 데이터의 원본은 배포된 사이트다.
//   배포 워크플로는 이것으로 직전 데이터를 받아 비교 기준으로 쓰고, 새로 받지 못하면 그대로 다시 올린다.
// - 로컬에서는 키 없이 실데이터로 개발할 때 쓴다.
// - 데이터마다 두 파일을 모두 받고 검증을 통과해야만 쓴다. 아니면 그 데이터는 쓰지 않고 경고만 한다
//   (종료 코드 0 — 워크플로는 이어서 새로 받는다).
// 사용: node scripts/pull_site_data.mjs [사이트 주소]   (생략하면 https://rluvu2.github.io/TouchLive)
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { BIKE_FILES, validateBikeOutputs } from './fetch_bike_data.mjs';
import { GAS_FILES, validateGasOutputs } from './fetch_gas_data.mjs';
import { FILES, validateOutputs } from './fetch_place_data.mjs';

const DEFAULT_SITE = 'https://rluvu2.github.io/TouchLive';
const TIMEOUT_MS = 20_000;

/** @param {string} msg */
function warn(msg) {
  console.warn(process.env.GITHUB_ACTIONS ? `::warning::${msg.replace(/\n/g, '%0A')}` : msg);
}

/** @param {string} file @param {string} text */
function writeAtomic(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
}

/**
 * 사이트에서 데이터 파일 하나를 받는다.
 * Pages CDN은 최대 10분(max-age=600) 묵은 사본을 줄 수 있고 쿼리·no-cache로도 우회되지 않는다(2026-12-01 확인).
 * 그래서 배포 직후에는 한 구간 전 데이터가 올 수 있다 — 실시간 인구는 비교 기준이 늦을 뿐이라 워크플로가 121곳을 한 번 더 받고,
 * 기름값은 워크플로가 Actions 캐시에 남긴 직전 상태와 비교해 새것을 쓴다(fetch_gas_data.mjs --state).
 * @param {string} site @param {string} name
 */
async function download(site, name) {
  const res = await fetch(`${site}/public/data/${name}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.text();
}

/**
 * 데이터 한 벌(두 파일)을 받아 검증하고 쓴다.
 * @param {string} site
 * @param {{ label: string, live: string, meta: string, liveFile: string, metaFile: string, validate: (out: { data: Record<string, any>, meta: Record<string, any> }) => string[], count: (data: Record<string, any>) => string }} set
 */
async function pull(site, set) {
  let liveText;
  let metaText;
  try {
    [liveText, metaText] = await Promise.all([download(site, set.live), download(site, set.meta)]);
  } catch (e) {
    const why = e instanceof Error ? (e.name === 'TimeoutError' ? '시간 초과' : e.message) : String(e);
    warn(`배포된 ${set.label} 데이터를 받지 못했다(${why}) — 쓰지 않는다.`);
    return;
  }
  /** @type {string[]} */
  let problems;
  /** @type {{ data: Record<string, any>, meta: Record<string, any> } | null} */
  let out = null;
  try {
    out = { data: JSON.parse(liveText), meta: JSON.parse(metaText) };
    problems = out.data && out.meta ? set.validate(out) : ['빈 JSON'];
  } catch (e) {
    problems = [`JSON 오류: ${e instanceof Error ? e.message : e}`];
  }
  if (!out || problems.length) {
    warn(`배포된 ${set.label} 데이터가 검증을 통과하지 못했다 — 쓰지 않는다.\n  ${problems.slice(0, 10).join('\n  ')}`);
    return;
  }
  writeAtomic(set.liveFile, liveText);
  writeAtomic(set.metaFile, metaText);
  console.log(`배포된 ${set.label} 데이터를 받았다 — 기준 ${out.data.updatedAt} · ${out.meta.source} · ${set.count(out.data)} (${site})`);
}

async function main() {
  const site = (process.argv[2] || DEFAULT_SITE).replace(/\/+$/, '');
  const geo = JSON.parse(readFileSync(FILES.geo, 'utf8'));
  const placeIds = new Set(geo.places.map((/** @type {{ id: string }} */ p) => p.id));
  await Promise.all([
    pull(site, {
      label: '실시간 인구',
      live: 'places_live.json',
      meta: 'meta.json',
      liveFile: FILES.live,
      metaFile: FILES.meta,
      validate: (out) => validateOutputs(out, placeIds),
      count: (data) => `${data.nodes.length}곳`,
    }),
    pull(site, {
      label: '기름값',
      live: 'gas_live.json',
      meta: 'gas_meta.json',
      liveFile: GAS_FILES.live,
      metaFile: GAS_FILES.meta,
      validate: validateGasOutputs,
      count: (data) => `주유소 ${data.nodes.length}곳`,
    }),
    pull(site, {
      label: '따릉이',
      live: 'bike_live.json',
      meta: 'bike_meta.json',
      liveFile: BIKE_FILES.live,
      metaFile: BIKE_FILES.meta,
      validate: validateBikeOutputs,
      count: (data) => `대여소 ${data.nodes.length}곳`,
    }),
  ]);
}

await main();
