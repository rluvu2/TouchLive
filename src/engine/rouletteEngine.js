// @ts-check
/**
 * 더블 랜덤 룰렛 — 구역(장소 수 + 중심)과 룰을 뽑는다(crowd-mix는 지표도 — drawOne). 랜덤은 여기에만 쓴다(해석 결정 #5).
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
// 구역 확대(해석 결정 #11)
const DEFAULT_ASPECT = 2; // 화면 비율(가로/세로)을 모를 때 — 플레이 화면은 늘 가로다
const MIN_HALF_WIDTH_M = 300; // 이보다 좁게 확대하지 않는다
const EDGE_ROOM_RATIO = 1.12; // 마지막 장소가 화면 끝에 붙지 않게 상자를 더 넓힐 수 있는 최대 비율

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
 * 화면 비율의 상자를 중심에서 키워 가며, 안에 든 장소가 count곳이 되는 가장 작은 상자를 찾는다.
 * 상자 안의 장소는 모두 구역 멤버(선택 가능)다 — "확대한 화면 안은 다 고를 수 있다".
 * 장소가 상자 안에 있다 ⟺ max(|dx|, |dy|·aspect) ≤ 상자 반폭. 그래서 이 값으로 정렬하면 바로 구해진다.
 * @param {SpotNode[]} nodes 활성 장소 @param {SpotNode} center @param {number} count
 * @param {number} aspect 화면 비율(가로/세로)
 */
export function frameByCount(nodes, center, count, aspect) {
  const keyed = nodes
    .map((n) => ({ n, k: Math.max(Math.abs(n.svgX - center.svgX), Math.abs(n.svgY - center.svgY) * aspect) }))
    .sort((a, b) => a.k - b.k || (a.n.id < b.n.id ? -1 : a.n.id > b.n.id ? 1 : 0));
  const last = keyed[Math.min(count, keyed.length) - 1].k;
  const next = keyed[count]?.k ?? last * EDGE_ROOM_RATIO;
  // 다음 장소가 들어오지 않는 범위에서 조금 여유를 둔다. 같은 거리(동률)면 함께 들어온다.
  const half = Math.max(Math.min((last + next) / 2, last * EDGE_ROOM_RATIO), last + 1, MIN_HALF_WIDTH_M);
  const halfH = half / aspect;
  return {
    box: { x: center.svgX - half, y: center.svgY - halfH, w: 2 * half, h: 2 * halfH }, // 반올림하지 않는다 — 멤버 판정과 정확히 맞춘다
    members: keyed.filter((e) => e.k <= half).map((e) => e.n),
  };
}

/** 기본 구역 이름 — "광화문·덕수궁 일대" @param {SpotNode} center */
export const zoneName = (center) => `${center.label} 일대`;

/**
 * 구역 추첨(해석 결정 #11): 장소 수 N(8~20)과 중심 장소를 뽑고, 화면에 N곳이 들어오도록 확대한다.
 * 확대한 화면 안의 장소는 모두 고를 수 있다.
 * @param {SpotNode[]} nodes
 * @param {{ random?: () => number, min?: number, max?: number, count?: number, centerId?: string, aspect?: number, name?: (center: SpotNode) => string }} [opts]
 *   aspect: 지도에 쓸 수 있는 화면 영역의 가로/세로 — 렌더러가 알려 준다
 *   name: 구역 이름 — 중심 장소로 짓는다(기본 "<이름> 일대", gas-sniper는 가까운 주요 장소 이름)
 * @returns {MapSector}
 */
export function drawSector(nodes, opts = {}) {
  const random = opts.random ?? Math.random;
  const min = opts.min ?? RULES.SECTOR_MIN_PLACES;
  const max = Math.max(min, opts.max ?? RULES.SECTOR_MAX_PLACES);
  const active = activeNodes(nodes);
  if (active.length < min) throw new RangeError(`활성 장소가 ${active.length}곳뿐이라 구역을 만들 수 없다(최소 ${min}곳)`);
  const count = Math.min(opts.count ?? min + Math.floor(random() * (max - min + 1)), active.length);
  const center = opts.centerId ? active.find((n) => n.id === opts.centerId) : active[Math.floor(random() * active.length)];
  if (!center) throw new RangeError(`중심 장소 ${opts.centerId}가 활성 장소가 아니다`);
  const aspect = opts.aspect && opts.aspect > 0 ? opts.aspect : DEFAULT_ASPECT;
  const { box, members } = frameByCount(active, center, count, aspect);
  return {
    sectorId: `sector_${center.id}_${members.length}`,
    sectorName: opts.name ? opts.name(center) : zoneName(center),
    viewBox: box,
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
 * BLACKJACK 타깃(비율용) — 구역 멤버 값의 최솟값~최댓값 사이에서 랜덤, step 단위로 반올림.
 * 비율은 장소끼리 차이가 좁아서(예: 여성 비율 44~57%) 평균 ±30%로 뽑으면 대부분 값 범위 밖에 떨어진다.
 * @param {SpotNode[]} members @param {() => number} [random] @param {number} [step]
 */
export function drawTargetWithin(members, random = Math.random, step = RULES.RATE_TARGET_STEP) {
  const values = members.map((n) => n.metricValue);
  const lo = Math.min(...values);
  const v = lo + random() * (Math.max(...values) - lo);
  return Math.round(Math.round(v / step) * step * 1e6) / 1e6; // 0.1 단위 곱셈의 부동소수점 꼬리를 없앤다
}

/**
 * 목록에서 하나를 고르게 뽑는다(지표 룰렛 등).
 * @template T @param {readonly T[]} items @param {() => number} [random]
 * @returns {T}
 */
export function drawOne(items, random = Math.random) {
  if (!items.length) throw new RangeError('뽑을 것이 없다');
  return items[Math.floor(random() * items.length)];
}

/**
 * 룰 추첨: MAX · MIN · BLACKJACK 중 하나.
 * @param {SpotNode[]} members
 * @param {{ random?: () => number, target?: (members: SpotNode[], random: () => number) => number }} [opts]
 *   target: BLACKJACK 타깃을 뽑는 함수(기본 drawTarget — 평균 부근의 읽기 좋은 수)
 * @returns {RoundRule}
 */
export function drawRule(members, opts = {}) {
  const random = opts.random ?? Math.random;
  const target = opts.target ?? drawTarget;
  const winCondition = WIN_CONDITIONS[Math.floor(random() * WIN_CONDITIONS.length)];
  return winCondition === 'target_closest' ? { winCondition, targetValue: target(members, random) } : { winCondition };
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
