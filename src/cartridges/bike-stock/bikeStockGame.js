// @ts-check
/**
 * 서울 따릉이 남은 자전거 내기(bike-stock) — 지금 대여소에 남아 있는 따릉이 수로 승부한다(해석 결정 #27).
 * hotspot과 같은 지도·진행(mapPickGame.js) — 룰렛 2칸: 구역 · 룰.
 * - 고를 수 있는 곳: 서울 따릉이 대여소(약 2,700곳). 121곳 영역은 배경으로만 그린다.
 * - 값: 지금 거치된 자전거 수(대). 역 출구 · 한강 · 주거지와 시간대를 알면 조금 유리하다.
 * - 동점: 거치율(거치대 대비 자전거 %)로 가린다 — 가장 많은 곳이면 높은 쪽, 가장 적은 곳이면 낮은 쪽, 가까운 곳이면 높은 쪽이 앞.
 * - 데이터: bike_live.json(서울시 공공자전거 실시간 대여정보 — 배포 실행마다 수집, scripts/fetch_bike_data.mjs).
 */
import { drawRule, drawTargetWithin } from '../../engine/rouletteEngine.js';
import { DATA_STALE_MS, RULES } from '../../engine/rules.js';
import { formatCount } from '../../renderers/format.js';
import { cycle, mountMapPickGame } from '../mapPickGame.js';

/** @typedef {import('../../engine/types.js').CartridgeData} CartridgeData */
/** @typedef {import('../../engine/types.js').RoundRule} RoundRule */
/** @typedef {import('../../engine/types.js').SpotNode} SpotNode */
/** @typedef {import('../mapPickGame.js').MapPickSpec} MapPickSpec */
/** @typedef {import('../../adapters/dataAdapter.js').DataAdapter} DataAdapter */
/** @typedef {import('../../engine/types.js').TrackFn} TrackFn */

/**
 * 룰 이름 — 세 명제만 쓴다(해석 결정 #19의 대수판). 룰렛 릴에 이 이름이 멈춘다.
 * @param {Pick<RoundRule, 'winCondition'> & { targetValue?: number | string }} rule targetValue에 문자열을 주면 그대로 쓴다
 */
export function ruleLabel(rule) {
  if (rule.winCondition === 'highest') return '가장 많은 곳';
  if (rule.winCondition === 'lowest') return '가장 적은 곳';
  const target = typeof rule.targetValue === 'string' ? rule.targetValue : formatCount(rule.targetValue ?? 0);
  return `${target}대에 가장 가까운 곳`;
}

/** 질문 — "남은 따릉이가 가장 많은 곳"처럼 명제 하나. @param {RoundRule} rule */
export const questionFor = (rule) => `남은 따릉이가 ${ruleLabel(rule)}`;

/** 룰렛 릴에 스쳐 지나가는 이름. 숫자 자리는 ○○ — 구역 값에서 만든 수는 발표 전 힌트가 되므로 쓰지 않는다(CLAUDE.md 5장). */
const RULE_REEL = Object.freeze([
  ruleLabel({ winCondition: 'highest' }),
  ruleLabel({ winCondition: 'lowest' }),
  ruleLabel({ winCondition: 'target_closest', targetValue: '○○' }),
]);

/**
 * 룰 추첨 — MAX · MIN · BLACKJACK. BLACKJACK 타깃은 구역 대수의 최소~최대 사이(1대 단위).
 * @param {SpotNode[]} members @param {() => number} [random]
 * @returns {RoundRule}
 */
export function drawBikeRule(members, random = Math.random) {
  const target = (/** @type {SpotNode[]} */ m, /** @type {() => number} */ r) => drawTargetWithin(m, r, RULES.BIKE_TARGET_STEP);
  return drawRule(members, { random, target });
}

/** 구역 이름 — 중심 대여소 이름("망원역 1번출구 앞 일대"). 대여소가 빽빽해 구역이 좁으므로 주요 장소 이름보다 정확하다 @param {SpotNode} center */
export const zoneName = (center) => {
  const zone = /** @type {{ zone?: unknown }} */ (center.meta ?? {}).zone;
  return `${typeof zone === 'string' && zone ? zone : center.label} 일대`;
};

/** @type {MapPickSpec} */
export const BIKE_STOCK = Object.freeze({
  id: 'bike-stock',
  title: '서울 따릉이 남은 자전거 내기',
  dataset: 'bike_live',
  metaDataset: 'bike_meta',
  scanText: '서울 따릉이 대여소 관측 중…',
  staleMs: DATA_STALE_MS.bike, // 배포 실행(5분 구간)마다 받는다 — 한 시간 넘게 묵으면 '지연'
  zoneName,
  places: (/** @type {CartridgeData} */ data) => data.nodes,
  drawRule: drawBikeRule,
  question: questionFor,
  rouletteTitle: 'SECTOR · RULE 추첨',
  reels: (rule) => [{ kind: 'rule', items: cycle(RULE_REEL), final: ruleLabel(rule) }],
  caption: questionFor,
  result: (rule) => {
    const tie =
      rule.winCondition === 'lowest'
        ? '같으면 거치율(거치대 대비 자전거)이 낮은 곳이 앞서요.'
        : `${rule.winCondition === 'target_closest' ? '차이가 ' : ''}같으면 거치율(거치대 대비 자전거)이 높은 곳이 앞서요.`;
    return {
      title: `${questionFor(rule)}이 1위`,
      note: `값은 서울시 공공자전거 실시간 대여정보의 거치 대수예요. ${tie}`,
      tieBreak: '동점 → 거치율로 가림',
      details: (node) => {
        const shared = node.tieBreakerValue;
        return [node.subLabel ?? '', shared !== undefined && Number.isFinite(shared) ? `거치율 ${formatCount(shared)}%` : ''];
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
  return mountMapPickGame(root, ctx, BIKE_STOCK);
}
