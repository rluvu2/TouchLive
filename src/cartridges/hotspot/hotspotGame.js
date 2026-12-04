// @ts-check
/**
 * 서울 핫플 실시간 인구 내기(hotspot) — 지금 그곳의 실시간 인구로 승부한다.
 * 진행(룰렛 → 선택 → 락온 → 발표)은 공용 mapPickGame.js가 하고, 여기에는 이 게임의 룰과 문구만 둔다.
 */
import { drawRule } from '../../engine/rouletteEngine.js';
import { formatCount } from '../../renderers/format.js';
import { cycle, mountMapPickGame } from '../mapPickGame.js';

/** @typedef {import('../../engine/types.js').RoundRule} RoundRule */
/** @typedef {import('../../engine/types.js').SpotNode} SpotNode */
/** @typedef {import('../mapPickGame.js').MapPickSpec} MapPickSpec */
/** @typedef {import('../../adapters/dataAdapter.js').DataAdapter} DataAdapter */
/** @typedef {import('../../engine/types.js').TrackFn} TrackFn */

/**
 * 룰 이름 — 세 명제만 쓴다(해석 결정 #19). 룰렛 릴에 이 이름이 멈춘다.
 * @param {Pick<RoundRule, 'winCondition'> & { targetValue?: number | string }} rule targetValue에 문자열을 주면 숫자 대신 그대로 쓴다
 */
export function ruleLabel(rule) {
  if (rule.winCondition === 'highest') return '가장 많은 곳';
  if (rule.winCondition === 'lowest') return '가장 적은 곳';
  const target = typeof rule.targetValue === 'string' ? rule.targetValue : formatCount(rule.targetValue ?? 0);
  return `${target}명에 가장 가까운 곳`;
}

/** 질문 — "실시간 인구가 가장 많은 곳"처럼 명제 하나(해석 결정 #19). @param {RoundRule} rule */
export function questionFor(rule) {
  return `실시간 인구가 ${ruleLabel(rule)}`;
}

/** 룰렛 릴에 스쳐 지나가는 룰 이름. 숫자 자리는 ○○ — 구역 값에서 만든 수는 발표 전 힌트가 되므로 쓰지 않는다(CLAUDE.md 5장). */
const RULE_REEL = Object.freeze([
  ruleLabel({ winCondition: 'highest' }),
  ruleLabel({ winCondition: 'lowest' }),
  ruleLabel({ winCondition: 'target_closest', targetValue: '○○' }),
]);

/** @type {MapPickSpec} */
export const HOTSPOT = Object.freeze({
  id: 'hotspot',
  title: '서울 핫플 실시간 인구 내기',
  drawRule: (members, random) => drawRule(members, { random }),
  question: questionFor,
  rouletteTitle: 'SECTOR · RULE 추첨',
  reels: (rule) => [{ kind: 'rule', items: cycle(RULE_REEL), final: ruleLabel(rule) }],
  caption: ruleLabel,
  result: (rule) => ({
    title: `${rule.winCondition === 'target_closest' ? ruleLabel(rule) : questionFor(rule)}이 1위`,
    note: '값은 인구 구간의 중앙값이에요. 같으면 2030 인구(추정)로 가립니다.',
    tieBreak: '동점 → 2030 인구로 가림',
    details: (node) => {
      const m = node.meta;
      if (!m) return [];
      return [m.congestLevel, `${formatCount(m.ppltnMin)}~${formatCount(m.ppltnMax)}명`, m.rate2030 != null ? `2030 ${m.rate2030}%` : ''];
    },
  }),
});

/**
 * @param {HTMLElement} root
 * @param {{ adapter: DataAdapter, random?: () => number, track?: TrackFn, onPageHide?: (cb: () => void) => void }} ctx
 *   track · onPageHide: 측정(해석 결정 #26) — 없으면 측정하지 않는다
 */
export function mount(root, ctx) {
  return mountMapPickGame(root, ctx, HOTSPOT);
}
