// @ts-check
/**
 * 게임 규칙 핵심 수치 — CLAUDE.md 6장. 코드에 흩뿌리지 말고 여기서만 정한다.
 * 바꾸려면 명세(와 CLAUDE.md)부터 고친다.
 */
export const RULES = Object.freeze({
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 8,
  LOCK_HOLD_MS: 2500,
  BUBBLE_OFFSET_PX: 60,
  SECTOR_MIN_PLACES: 8,
  SECTOR_MAX_PLACES: 20,
  OVERVIEW_MS: 800,
  ROULETTE_MS: 1500,
  REROLLS_PER_ROUND: 1,
  /** BLACKJACK 타깃 = 구역 활성 장소 평균 × (1 ± 이 값) 안에서 랜덤 */
  BLACKJACK_TARGET_SPREAD: 0.3,
});

/** @type {ReadonlyArray<import('./types.js').WinConditionType>} */
export const WIN_CONDITIONS = Object.freeze(['highest', 'lowest', 'target_closest']);

/** 승리 조건 UI 라벨(해석 결정 #4). @type {Readonly<Record<import('./types.js').WinConditionType, string>>} */
export const WIN_LABELS = Object.freeze({ highest: 'MAX', lowest: 'MIN', target_closest: 'BLACKJACK' });
