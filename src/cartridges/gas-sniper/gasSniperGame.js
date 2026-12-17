// @ts-check
/**
 * 서울 주유소 기름값 내기(gas-sniper) — 지금 오피넷에 올라온 리터당 판매가격으로 승부한다(해석 결정 #24).
 * hotspot과 같은 지도·진행(mapPickGame.js)에 판마다 유종(휘발유 · 경유)을 하나 더 뽑는다 — 룰렛 3칸: 구역 · 유종 · 룰.
 * - 고를 수 있는 곳: 서울 주유소(약 400곳) 중 두 유종 가격이 모두 있는 곳. 121곳 영역은 배경으로만 그린다.
 * - 값: 그 유종의 리터당 가격(원). 상표 · 셀프 여부 · 동네를 알면 조금 유리하다.
 * - 동점: 다른 유종의 가격으로 가린다(가장 싼 곳이면 다른 유종도 싼 쪽이, 가장 비싼 곳이면 비싼 쪽이 앞).
 * - 데이터: gas_live.json(오피넷 — 하루 다섯 번 반영 시각마다 수집, scripts/fetch_gas_data.mjs).
 */
import { drawOne, drawRule, drawTargetWithin } from '../../engine/rouletteEngine.js';
import { DATA_STALE_MS, RULES } from '../../engine/rules.js';
import { formatCount } from '../../renderers/format.js';
import { cycle, mountMapPickGame } from '../mapPickGame.js';

/** @typedef {import('../../engine/types.js').CartridgeData} CartridgeData */
/** @typedef {import('../../engine/types.js').RoundRule} RoundRule */
/** @typedef {import('../../engine/types.js').SpotNode} SpotNode */
/** @typedef {import('../../engine/types.js').StationNode} StationNode */
/** @typedef {import('../mapPickGame.js').MapPickSpec} MapPickSpec */
/** @typedef {import('../../adapters/dataAdapter.js').DataAdapter} DataAdapter */
/** @typedef {import('../../engine/types.js').TrackFn} TrackFn */
/** @typedef {'gasoline' | 'diesel'} FuelId */

/** @type {ReadonlyArray<{ id: FuelId, label: string }>} */
export const FUELS = Object.freeze([
  { id: 'gasoline', label: '휘발유' },
  { id: 'diesel', label: '경유' },
]);

/** @param {string | undefined} id */
export function fuelById(id) {
  const f = FUELS.find((x) => x.id === id);
  if (!f) throw new Error(`알 수 없는 유종: ${id}`);
  return f;
}

/** 동점을 가리는 다른 유종 @param {string | undefined} id @returns {FuelId} */
export const otherFuel = (id) => (fuelById(id).id === 'gasoline' ? 'diesel' : 'gasoline');

/** SpotNode로 받은 주유소 노드 — meta가 StationMeta다 @param {SpotNode[]} nodes */
const asStations = (nodes) => /** @type {StationNode[]} */ (/** @type {unknown} */ (nodes));

/** 리터당 가격(원) — 없으면 null @param {StationNode} node @param {FuelId} fuel */
const priceOf = (node, fuel) => {
  const v = node.meta?.[fuel];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/**
 * 고를 수 있는 주유소 — 두 유종 가격이 모두 있는 곳(유종을 판마다 뽑으므로).
 * @param {SpotNode[]} nodes
 * @returns {SpotNode[]}
 */
export function gasPlaces(nodes) {
  return nodes.filter((n) => FUELS.every((f) => priceOf(/** @type {StationNode} */ (/** @type {unknown} */ (n)), f.id) !== null));
}

/**
 * 판정 값을 채운다 — metricValue = 그 유종 가격(원), tieBreakerValue = 다른 유종 가격.
 * @param {SpotNode[]} nodes @param {string | undefined} fuelId
 * @returns {SpotNode[]}
 */
export function scoreStations(nodes, fuelId) {
  const fuel = fuelById(fuelId).id;
  const other = otherFuel(fuel);
  return asStations(nodes).map((n) => {
    const tie = priceOf(n, other);
    return /** @type {SpotNode} */ (/** @type {unknown} */ ({ ...n, metricValue: priceOf(n, fuel) ?? Number.NaN, metricUnit: '원', tieBreakerValue: tie ?? undefined }));
  });
}

/**
 * 룰 추첨 — 유종 하나 + MAX · MIN · BLACKJACK. BLACKJACK 타깃은 구역 가격의 최소~최대 사이(10원 단위).
 * @param {SpotNode[]} members @param {() => number} [random]
 * @returns {RoundRule}
 */
export function drawGasRule(members, random = Math.random) {
  const fuel = drawOne(FUELS, random);
  const target = (/** @type {SpotNode[]} */ m, /** @type {() => number} */ r) => drawTargetWithin(m, r, RULES.PRICE_TARGET_STEP);
  return { metric: fuel.id, ...drawRule(scoreStations(members, fuel.id), { random, target }) };
}

/**
 * 룰 이름(유종 뒤에 오는 말) — 세 명제만 쓴다(해석 결정 #19의 가격판). 룰렛 릴에 이 이름이 멈춘다.
 * @param {Pick<RoundRule, 'winCondition'> & { targetValue?: number | string }} rule targetValue에 문자열을 주면 그대로 쓴다
 */
export function conditionLabel(rule) {
  if (rule.winCondition === 'highest') return '가장 비싼 곳';
  if (rule.winCondition === 'lowest') return '가장 싼 곳';
  const target = typeof rule.targetValue === 'string' ? rule.targetValue : formatCount(rule.targetValue ?? 0);
  return `${target}원에 가장 가까운 곳`;
}

/** 유종 이름 — "휘발유 값" @param {Pick<RoundRule, 'metric'>} rule */
export const fuelLabel = (rule) => `${fuelById(rule.metric).label} 값`;

/** 질문 — "휘발유 값이 가장 싼 곳"처럼 명제 하나. @param {RoundRule} rule */
export function questionFor(rule) {
  return `${fuelLabel(rule)}이 ${conditionLabel(rule)}`;
}

/** 룰렛 릴에 스쳐 지나가는 이름. 숫자 자리는 ○○ — 구역 가격에서 만든 수는 발표 전 힌트가 되므로 쓰지 않는다(CLAUDE.md 5장). */
const FUEL_REEL = Object.freeze(FUELS.map((f) => `${f.label} 값`));
const CONDITION_REEL = Object.freeze([
  conditionLabel({ winCondition: 'lowest' }),
  conditionLabel({ winCondition: 'highest' }),
  conditionLabel({ winCondition: 'target_closest', targetValue: '○,○○○' }),
]);

/** 구역 이름 — 중심 주유소에서 가장 가까운 서울 주요 장소로 짓는다("강남역 일대") @param {SpotNode} center */
export const zoneName = (center) => `${/** @type {StationNode} */ (/** @type {unknown} */ (center)).meta?.near || center.label} 일대`;

/** @type {MapPickSpec} */
export const GAS_SNIPER = Object.freeze({
  id: 'gas-sniper',
  title: '서울 주유소 기름값 내기',
  dataset: 'gas_live',
  metaDataset: 'gas_meta',
  scanText: '서울 주유소 기름값 관측 중…',
  staleMs: DATA_STALE_MS.gas, // 오피넷 반영 간격이 밤에는 7시간(19시 → 02시)이다
  zoneName,
  places: (/** @type {CartridgeData} */ data) => gasPlaces(data.nodes),
  drawRule: drawGasRule,
  score: (nodes, rule) => scoreStations(nodes, rule.metric),
  question: questionFor,
  rouletteTitle: 'SECTOR · FUEL · RULE 추첨',
  reels: (rule) => [
    { kind: 'metric', items: cycle(FUEL_REEL), final: fuelLabel(rule) },
    { kind: 'rule', items: cycle(CONDITION_REEL), final: conditionLabel(rule) },
  ],
  caption: questionFor,
  result: (rule) => {
    const fuel = fuelById(rule.metric).label;
    const other = fuelById(otherFuel(rule.metric)).label;
    const tie =
      rule.winCondition === 'target_closest'
        ? `차이가 같으면 ${other} 값이 비싼 곳이 앞서요.`
        : `같으면 ${other} 값이 ${rule.winCondition === 'lowest' ? '싼' : '비싼'} 곳이 앞서요.`;
    return {
      title: `${questionFor(rule)}이 1위`,
      note: `값은 오피넷에 올라온 ${fuel} 리터당 판매가격이에요. ${tie}`,
      tieBreak: `동점 → ${other} 값으로 가림`,
      details: (node) => {
        const tieValue = node.tieBreakerValue;
        return [node.subLabel ?? '', tieValue !== undefined && Number.isFinite(tieValue) ? `${other} ${formatCount(tieValue)}원` : ''];
      },
    };
  },
});

/**
 * @param {HTMLElement} root
 * @param {{ adapter: DataAdapter, random?: () => number, track?: TrackFn, onPageHide?: (cb: () => void) => void }} ctx
 *   track · onPageHide: 측정(해석 결정 #26) — 없으면 측정하지 않는다
 */
export function mount(root, ctx) {
  return mountMapPickGame(root, ctx, GAS_SNIPER);
}
