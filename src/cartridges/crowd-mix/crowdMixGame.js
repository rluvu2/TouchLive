// @ts-check
/**
 * 서울 핫플 인구 구성 내기(crowd-mix) — "누가 모였나"(해석 결정 #23).
 * hotspot과 같은 121곳 · 같은 지도 · 같은 진행(mapPickGame.js)에, 판마다 지표(연령대·성별 비율)를 하나 더 뽑는다.
 * - 값: 지금 그곳에 있는 사람 중 그 무리(예: 20대)의 비율(%). 큰 곳이 늘 이기지 않고, 동네 성격을 알면 조금 유리하다.
 * - 동점: 그 무리의 인구(추정 = 인구 구간 중앙값 × 비율)로 가린다.
 * - 데이터: hotspot과 같은 places_live.json의 meta(ageRates · femaleRate) — 새 API 호출이 없다.
 */
import { drawOne, drawRule, drawTargetWithin } from '../../engine/rouletteEngine.js';
import { formatCount, formatMetric } from '../../renderers/format.js';
import { cycle, mountMapPickGame } from '../mapPickGame.js';

/** @typedef {import('../../engine/types.js').CartridgeData} CartridgeData */
/** @typedef {import('../../engine/types.js').PlaceMeta} PlaceMeta */
/** @typedef {import('../../engine/types.js').RoundRule} RoundRule */
/** @typedef {import('../../engine/types.js').SpotNode} SpotNode */
/** @typedef {import('../mapPickGame.js').MapPickSpec} MapPickSpec */
/** @typedef {import('../../adapters/dataAdapter.js').DataAdapter} DataAdapter */
/** @typedef {import('../../engine/types.js').TrackFn} TrackFn */

/**
 * 지표 하나 — 지금 그곳에 있는 사람 중 한 무리의 비율.
 * @typedef {Object} CrowdMetric
 * @property {string} id
 * @property {string} label                              무리 이름 — "20대" · "60대 이상" · "여성"
 * @property {(meta: PlaceMeta) => number | null} rate   비율(%) — 원천 값이 없으면 null
 */

/** @param {number} v */
const round1 = (v) => Math.round(v * 10) / 10;

/**
 * 연령대 칸을 더한 비율(소수 한 자리). ageRates 순서: 0~9세 · 10대 · 20대 · 30대 · 40대 · 50대 · 60대 · 70대 이상.
 * @param {...number} idx
 * @returns {(meta: PlaceMeta) => number | null}
 */
const ages =
  (...idx) =>
  (meta) =>
    meta.ageRates ? round1(idx.reduce((s, i) => s + /** @type {number[]} */ (meta.ageRates)[i], 0)) : null;

/** @type {readonly CrowdMetric[]} */
export const METRICS = Object.freeze([
  { id: 'age0_19', label: '10대 이하', rate: ages(0, 1) },
  { id: 'age20', label: '20대', rate: ages(2) },
  { id: 'age30', label: '30대', rate: ages(3) },
  { id: 'age40', label: '40대', rate: ages(4) },
  { id: 'age50', label: '50대', rate: ages(5) },
  { id: 'age60plus', label: '60대 이상', rate: ages(6, 7) },
  { id: 'female', label: '여성', rate: (meta) => meta.femaleRate },
]);

/** @param {string | undefined} id */
export function metricById(id) {
  const m = METRICS.find((x) => x.id === id);
  if (!m) throw new Error(`알 수 없는 지표: ${id}`);
  return m;
}

/**
 * 고를 수 있는 장소 — 지표를 모두 계산할 수 있는 곳만(원천에 비율이 비어 있는 곳은 뺀다).
 * @param {SpotNode[]} nodes
 */
export function crowdPlaces(nodes) {
  return nodes.filter((n) => n.meta && METRICS.every((m) => Number.isFinite(m.rate(/** @type {PlaceMeta} */ (n.meta)))));
}

/**
 * 판정 값을 채운다 — metricValue = 비율(%), tieBreakerValue = 그 무리 인구(추정).
 * @param {SpotNode[]} nodes @param {string | undefined} metricId
 * @returns {SpotNode[]}
 */
export function scoreNodes(nodes, metricId) {
  const metric = metricById(metricId);
  return nodes.map((n) => {
    const rate = n.meta ? metric.rate(n.meta) : null;
    const people = n.meta ? (n.meta.ppltnMin + n.meta.ppltnMax) / 2 : Number.NaN;
    return {
      ...n,
      metricValue: rate ?? Number.NaN,
      metricUnit: '%',
      tieBreakerValue: rate === null || !Number.isFinite(people) ? undefined : round1((people * rate) / 100),
    };
  });
}

/**
 * 룰 추첨 — 지표 하나 + MAX · MIN · BLACKJACK. BLACKJACK 타깃은 구역 값의 최소~최대 사이(0.5%p 단위).
 * @param {SpotNode[]} members @param {() => number} [random]
 * @returns {RoundRule}
 */
export function drawCrowdRule(members, random = Math.random) {
  const metric = drawOne(METRICS, random);
  return { metric: metric.id, ...drawRule(scoreNodes(members, metric.id), { random, target: drawTargetWithin }) };
}

/**
 * 룰 이름(지표 뒤에 오는 말) — 세 명제만 쓴다(해석 결정 #19의 비율판). 룰렛 릴에 이 이름이 멈춘다.
 * @param {Pick<RoundRule, 'winCondition'> & { targetValue?: number | string }} rule targetValue에 문자열을 주면 그대로 쓴다
 */
export function conditionLabel(rule) {
  if (rule.winCondition === 'highest') return '가장 높은 곳';
  if (rule.winCondition === 'lowest') return '가장 낮은 곳';
  const target = typeof rule.targetValue === 'string' ? rule.targetValue : formatMetric(rule.targetValue ?? 0, '%');
  return `${target}%에 가장 가까운 곳`;
}

/** 지표 이름 — "20대 비율" @param {Pick<RoundRule, 'metric'>} rule */
export const metricLabel = (rule) => `${metricById(rule.metric).label} 비율`;

/** 질문 — "20대 비율이 가장 높은 곳"처럼 명제 하나. @param {RoundRule} rule */
export function questionFor(rule) {
  return `${metricLabel(rule)}이 ${conditionLabel(rule)}`;
}

/** 룰렛 릴에 스쳐 지나가는 이름. 숫자 자리는 ○○ — 구역 값에서 만든 수는 발표 전 힌트가 되므로 쓰지 않는다(CLAUDE.md 5장). */
const METRIC_REEL = Object.freeze(METRICS.map((m) => `${m.label} 비율`));
const CONDITION_REEL = Object.freeze([
  conditionLabel({ winCondition: 'highest' }),
  conditionLabel({ winCondition: 'lowest' }),
  conditionLabel({ winCondition: 'target_closest', targetValue: '○○' }),
]);

/** 결과 카드에 적는 추정 인구 — 1,000명 이상은 10명 단위 @param {number} v */
const approx = (v) => formatCount(v >= 1000 ? Math.round(v / 10) * 10 : v);

/** @type {MapPickSpec} */
export const CROWD_MIX = Object.freeze({
  id: 'crowd-mix',
  title: '서울 핫플 인구 구성 내기',
  places: (/** @type {CartridgeData} */ data) => crowdPlaces(data.nodes),
  drawRule: drawCrowdRule,
  score: (nodes, rule) => scoreNodes(nodes, rule.metric),
  question: questionFor,
  rouletteTitle: 'SECTOR · WHO · RULE 추첨',
  reels: (rule) => [
    { kind: 'metric', items: cycle(METRIC_REEL), final: metricLabel(rule) },
    { kind: 'rule', items: cycle(CONDITION_REEL), final: conditionLabel(rule) },
  ],
  caption: questionFor,
  result: (rule) => {
    const group = metricById(rule.metric).label;
    return {
      title: `${questionFor(rule)}이 1위`,
      note: `값은 지금 그곳에 있는 사람 중 ${group}의 비율이에요. 같으면 ${group} 인구(추정)로 가립니다.`,
      tieBreak: `동점 → ${group} 인구로 가림`,
      details: (node) => {
        const m = node.meta;
        if (!m) return [];
        const people = node.tieBreakerValue;
        return [`인구 ${formatCount(m.ppltnMin)}~${formatCount(m.ppltnMax)}명`, people !== undefined && Number.isFinite(people) ? `${group} 약 ${approx(people)}명` : ''];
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
  return mountMapPickGame(root, ctx, CROWD_MIX);
}
