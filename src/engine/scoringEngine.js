// @ts-check
/**
 * 판정 — 해석 결정 #5. 결정론적이다: 같은 데이터·같은 선택이면 항상 같은 결과.
 * 1차 metricValue(BLACKJACK은 |값 − 타깃|), 2차 tieBreakerValue(2030 인구 추정).
 * - MAX: 많을수록 앞, 2차도 많을수록 앞
 * - MIN: 적을수록 앞, 2차도 적을수록 앞
 * - BLACKJACK: 타깃과 가까울수록 앞(위아래 무관·버스트 없음), 같은 거리면 2차가 많을수록 앞
 * 2차 값이 없는 장소는 2차 비교에서 진다. 2차까지 같으면 같은 순위(미결 #1 기본안: 공동 순위).
 */

/** @typedef {import('./types.js').SpotNode} SpotNode */
/** @typedef {import('./types.js').Pick} Pick */
/** @typedef {import('./types.js').RankedEntry} RankedEntry */
/** @typedef {import('./types.js').WinConditionType} WinConditionType */

/**
 * @param {WinConditionType} winCondition @param {SpotNode} node @param {number | undefined} targetValue
 */
export function primaryScore(winCondition, node, targetValue) {
  if (winCondition !== 'target_closest') return node.metricValue;
  if (!Number.isFinite(targetValue)) throw new Error('BLACKJACK에는 targetValue가 필요하다');
  return Math.abs(node.metricValue - /** @type {number} */ (targetValue));
}

/** @typedef {{ score: number, tie: number | undefined }} Scored */

/**
 * 앞서는 쪽이 음수가 되는 비교 함수.
 * @param {WinConditionType} winCondition
 * @returns {(a: Scored, b: Scored) => number}
 */
export function comparator(winCondition) {
  /** @param {number | undefined} v @param {number} missing */
  const t = (v, missing) => (Number.isFinite(v) ? /** @type {number} */ (v) : missing);
  if (winCondition === 'highest') return (a, b) => b.score - a.score || t(b.tie, -Infinity) - t(a.tie, -Infinity) || 0;
  if (winCondition === 'lowest') return (a, b) => a.score - b.score || t(a.tie, Infinity) - t(b.tie, Infinity) || 0;
  return (a, b) => a.score - b.score || t(b.tie, -Infinity) - t(a.tie, -Infinity) || 0;
}

/**
 * 선택을 순위로 바꾼다. 1위 = 면제, 꼴찌 = 당첨. 완전 동률은 같은 순위(1, 2, 2, 4 …).
 * @param {{ winCondition: WinConditionType, targetValue?: number, picks: Pick[], nodes: SpotNode[] }} input
 * @returns {RankedEntry[]}
 */
export function rankPicks({ winCondition, targetValue, picks, nodes }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const cmp = comparator(winCondition);
  const entries = picks.map((p) => {
    const node = byId.get(p.nodeId);
    if (!node) throw new Error(`선택한 장소 ${p.nodeId}가 데이터에 없다`);
    return { slot: p.slot, node, score: primaryScore(winCondition, node, targetValue), tie: node.tieBreakerValue };
  });
  // 순위가 같을 때의 표시 순서만 플레이어 번호로 고정한다.
  entries.sort((a, b) => cmp(a, b) || a.slot - b.slot);
  /** @type {number[]} */
  const ranks = [];
  entries.forEach((e, i) => ranks.push(i > 0 && cmp(entries[i - 1], e) === 0 ? ranks[i - 1] : i + 1));
  const lastRank = ranks.length ? ranks[ranks.length - 1] : 0;
  return entries.map((e, i) => ({
    slot: e.slot,
    node: e.node,
    score: e.score,
    rank: ranks[i],
    isFirst: ranks[i] === 1,
    isLast: lastRank > 1 && ranks[i] === lastRank,
  }));
}

/**
 * 포토 피니시 후보 — 발표 때 마지막에 천천히 결착시킬 슬롯(QA 지침 1.1 · 2.2, 해석 결정 #28). 나머지는 안전권이라 먼저 확정한다.
 * 꼴찌가 한 명이면 꼴찌와 바로 위 순위(그 순위가 공동이면 모두), 공동 꼴찌면 공동 꼴찌끼리, 전원 동률이면 모두.
 * 판정과는 상관없다 — 보여 주는 순서만 정한다.
 * @param {RankedEntry[]} ranked @returns {Set<number>}
 */
export function photoFinishSlots(ranked) {
  if (!ranked.length) return new Set();
  const last = Math.max(...ranked.map((e) => e.rank));
  const losers = ranked.filter((e) => e.rank === last);
  if (losers.length > 1) return new Set(losers.map((e) => e.slot));
  const above = Math.max(-Infinity, ...ranked.filter((e) => e.rank < last).map((e) => e.rank));
  return new Set(ranked.filter((e) => e.rank === last || e.rank === above).map((e) => e.slot));
}
