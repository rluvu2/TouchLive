// @ts-check
/**
 * 게임 규칙 핵심 수치 — CLAUDE.md 6장. 코드에 흩뿌리지 말고 여기서만 정한다.
 * 바꾸려면 명세(와 CLAUDE.md)부터 고친다.
 */
export const RULES = Object.freeze({
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 8,
  LOCK_HOLD_MS: 2500,
  /** 락온 에스컬레이션 — 버틴 지 이만큼 지나면 화면 · 진동이 한 단계씩 고조된다(QA 지침 2.2, 해석 결정 #28) */
  LOCK_TENSE_MS: 1500,
  LOCK_FINAL_MS: 2400,
  /** 무한 리셋 완화 — 돌던 게이지가 한 판에 이만큼 끊기면 "다 같이 꾹 멈춰요" 코칭과 가장자리 스캔 라인(QA 지침 1.3) */
  COACH_AFTER_RESETS: 3,
  BUBBLE_OFFSET_PX: 60,
  SECTOR_MIN_PLACES: 8,
  SECTOR_MAX_PLACES: 20,
  OVERVIEW_MS: 800,
  ROULETTE_MS: 1500,
  REROLLS_PER_ROUND: 1,
  /** BLACKJACK 타깃 = 구역 활성 장소 평균 × (1 ± 이 값) 안에서 랜덤 */
  BLACKJACK_TARGET_SPREAD: 0.3,
  /** 비율 지표(crowd-mix)의 BLACKJACK 타깃 = 구역 값의 최소~최대 사이에서 랜덤, 이 단위(%p)로 반올림 */
  RATE_TARGET_STEP: 0.5,
  /** 기름값(gas-sniper)의 BLACKJACK 타깃 = 구역 가격의 최소~최대 사이에서 랜덤, 이 단위(원)로 반올림 */
  PRICE_TARGET_STEP: 10,
  /** 따릉이(bike-stock)의 BLACKJACK 타깃 = 구역 대수의 최소~최대 사이에서 랜덤, 이 단위(대)로 반올림 */
  BIKE_TARGET_STEP: 1,
});

/**
 * 이보다 오래된 데이터는 실시간인 척하지 않는다 — LIVE 대신 '지연'(앰버)으로 보인다(해석 결정 #28, QA 지침 2.4).
 * 데이터마다 갱신 주기가 달라 기준이 다르다. 게임(MapPickSpec.staleMs)과 허브 티커가 같이 쓴다.
 */
export const DATA_STALE_MS = Object.freeze({
  /** 실시간 인구 — 5분마다 받지만 원천이 30분 남짓 늦다(CLAUDE.md 9장) */
  places: 3 * 3600_000,
  /** 기름값 — 오피넷 반영 간격이 밤에는 7시간(19시 → 02시)이다 */
  gas: 8 * 3600_000,
  /** 따릉이 — 배포 실행(5분 구간)마다 받는다 */
  bike: 3600_000,
});

/** 승리 조건 — 명세의 MAX · MIN · BLACKJACK. 화면 문구는 카트리지가 정한다(해석 결정 #19). @type {ReadonlyArray<import('./types.js').WinConditionType>} */
export const WIN_CONDITIONS = Object.freeze(['highest', 'lowest', 'target_closest']);
