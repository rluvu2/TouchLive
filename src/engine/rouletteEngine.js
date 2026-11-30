// @ts-check
/**
 * 더블 랜덤 룰렛 — 구역(장소 수 + 중심)과 룰을 뽑는다. 랜덤은 여기에만 쓴다(해석 결정 #5).
 * 난수는 주입받는다(테스트·재현용).
 */
import { RULES, WIN_CONDITIONS } from './rules.js';

/** @typedef {import('./types.js').SpotNode} SpotNode */
/** @typedef {import('./types.js').MapSector} MapSector */
/** @typedef {import('./types.js').RoundRule} RoundRule */
/** @typedef {import('./types.js').CartridgeData} CartridgeData */
/** @typedef {import('./types.js').GameCartridge} GameCartridge */

// 구역 상자 여백 — 화면 맞춤은 렌더러가 한다
const FRAME_PAD_RATIO = 0.12;
const FRAME_MIN_PAD_M = 250;
const FRAME_MIN_SIZE_M = 1200;

/**
 * 시드 고정 난수(mulberry32) — 테스트와 재현용.
 * @param {number} seed
 * @returns {() => number}
 */
export function createSeededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 활성 장소 — 이번 데이터에 유효한 값이 있는 장소(해석 결정 #3).
 * @param {SpotNode[]} nodes
 */
export function activeNodes(nodes) {
  return nodes.filter((n) => Number.isFinite(n.metricValue) && Number.isFinite(n.svgX) && Number.isFinite(n.svgY));
}

/**
 * 구역 상자 — 멤버 대표점을 감싸는 상자 + 여백(지도 좌표).
 * @param {SpotNode[]} members
 * @returns {MapSector['viewBox']}
 */
export function frameNodes(members) {
  let x0 = Math.min(...members.map((n) => n.svgX));
  let x1 = Math.max(...members.map((n) => n.svgX));
  let y0 = Math.min(...members.map((n) => n.svgY));
  let y1 = Math.max(...members.map((n) => n.svgY));
  const pad = Math.max(FRAME_MIN_PAD_M, Math.max(x1 - x0, y1 - y0) * FRAME_PAD_RATIO);
  x0 -= pad;
  x1 += pad;
  y0 -= pad;
  y1 += pad;
  if (x1 - x0 < FRAME_MIN_SIZE_M) [x0, x1] = [(x0 + x1 - FRAME_MIN_SIZE_M) / 2, (x0 + x1 + FRAME_MIN_SIZE_M) / 2];
  if (y1 - y0 < FRAME_MIN_SIZE_M) [y0, y1] = [(y0 + y1 - FRAME_MIN_SIZE_M) / 2, (y0 + y1 + FRAME_MIN_SIZE_M) / 2];
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
}

/**
 * 구역 추첨(해석 결정 #11): 장소 수 N(8~20)과 중심 장소를 뽑고, 중심에서 가까운 활성 장소 N곳을 고른다.
 * @param {SpotNode[]} nodes
 * @param {{ random?: () => number, min?: number, max?: number, count?: number, centerId?: string }} [opts]
 * @returns {MapSector}
 */
export function drawSector(nodes, opts = {}) {
  const random = opts.random ?? Math.random;
  const min = opts.min ?? RULES.SECTOR_MIN_PLACES;
  const max = opts.max ?? RULES.SECTOR_MAX_PLACES;
  const active = activeNodes(nodes);
  if (active.length < min) throw new RangeError(`활성 장소가 ${active.length}곳뿐이라 구역을 만들 수 없다(최소 ${min}곳)`);
  const count = Math.min(opts.count ?? min + Math.floor(random() * (max - min + 1)), active.length);
  const center = opts.centerId ? active.find((n) => n.id === opts.centerId) : active[Math.floor(random() * active.length)];
  if (!center) throw new RangeError(`중심 장소 ${opts.centerId}가 활성 장소가 아니다`);
  const members = active
    .map((n) => ({ n, d: Math.hypot(n.svgX - center.svgX, n.svgY - center.svgY) }))
    .sort((a, b) => a.d - b.d || (a.n.id < b.n.id ? -1 : a.n.id > b.n.id ? 1 : 0))
    .slice(0, count)
    .map((e) => e.n);
  return {
    sectorId: `sector_${center.id}_${count}`,
    sectorName: `${center.label} 일대`,
    viewBox: frameNodes(members),
    stationIds: members.map((n) => n.id),
  };
}

/**
 * 구역 멤버 노드(구역 순서 그대로).
 * @param {MapSector} sector @param {SpotNode[]} nodes
 */
export function sectorMembers(sector, nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return sector.stationIds.map((id) => {
    const n = byId.get(id);
    if (!n) throw new Error(`구역 멤버 ${id}가 데이터에 없다`);
    return n;
  });
}

/**
 * 타깃을 읽기 좋은 수로: 1만 이상은 100 단위, 1천 이상은 50 단위, 그 밖은 10 단위.
 * @param {number} v
 */
export function niceRound(v) {
  const step = v >= 10000 ? 100 : v >= 1000 ? 50 : 10;
  return Math.max(step, Math.round(v / step) * step);
}

/**
 * BLACKJACK 타깃 — 구역 활성 장소 평균 부근에서 랜덤.
 * @param {SpotNode[]} members @param {() => number} [random]
 */
export function drawTarget(members, random = Math.random) {
  const mean = members.reduce((s, n) => s + n.metricValue, 0) / members.length;
  return niceRound(mean * (1 + (random() * 2 - 1) * RULES.BLACKJACK_TARGET_SPREAD));
}

/**
 * 룰 추첨: MAX · MIN · BLACKJACK 중 하나.
 * @param {SpotNode[]} members @param {{ random?: () => number }} [opts]
 * @returns {RoundRule}
 */
export function drawRule(members, opts = {}) {
  const random = opts.random ?? Math.random;
  const winCondition = WIN_CONDITIONS[Math.floor(random() * WIN_CONDITIONS.length)];
  return winCondition === 'target_closest' ? { winCondition, targetValue: drawTarget(members, random) } : { winCondition };
}

/**
 * 라운드 필드를 채워 완전한 GameCartridge를 만든다(해석 결정 #2). 문구는 카트리지가 정한다.
 * @param {CartridgeData} data @param {MapSector} sector @param {RoundRule} rule
 * @param {(rule: RoundRule) => string} questionFor
 * @returns {GameCartridge}
 */
export function buildRound(data, sector, rule, questionFor) {
  return { ...data, question: questionFor(rule), winCondition: rule.winCondition, targetValue: rule.targetValue, activeSector: sector };
}
