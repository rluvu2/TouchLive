// @ts-check
/**
 * 경로 · 외부 서비스 ID — 한 곳에만 둔다(해석 결정 #1, #16, #26).
 * 페이지가 메인(/)에도, 게임별 주소(/hotspot/)에도 있으므로 페이지 기준 상대경로 대신
 * 이 모듈의 위치(src/config.js)를 기준으로 저장소 루트(= 배포 루트)를 구한다.
 * Next.js로 옮기면 public/이 /로 서빙되므로 DATA_BASE · ASSET_BASE 두 줄만 바꾼다.
 * 측정 ID · 게시자 ID는 비밀 키가 아니다(페이지에 그대로 실린다). API 키는 여기 두지 않는다(CLAUDE.md 9장).
 */
const ROOT = new URL('../', import.meta.url);

export const DATA_BASE = new URL('public/data/', ROOT).href;
export const ASSET_BASE = new URL('public/assets/', ROOT).href;

/** 메인(허브) 주소 */
export const HUB_URL = ROOT.href;

/** 개인정보처리방침 주소 */
export const PRIVACY_URL = new URL('privacy.html', ROOT).href;

/** 게임별 바로가기 주소 — 예: …/TouchLive/hotspot/ @param {string} gameId */
export const gameUrl = (gameId) => new URL(`${encodeURIComponent(gameId)}/`, ROOT).href;

/** GA4 측정 ID — 속성 TOUCH LIVE, 웹 스트림 "TOUCH LIVE 웹" */
export const GA_MEASUREMENT_ID = 'G-ZJJEBD13LK';

/** 애드센스 게시자 ID — index.html의 meta · ins에도 같은 값이 적혀 있다 */
export const ADSENSE_CLIENT = 'ca-pub-8936246992967992';

/** 애드센스 광고 단위 "TOUCH LIVE 허브 하단"(반응형) — 광고는 허브 하단 이 한 자리뿐이다 */
export const ADSENSE_HUB_SLOT = '6076116771';
