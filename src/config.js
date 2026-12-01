// @ts-check
/**
 * 경로 설정 — 한 곳에만 둔다(해석 결정 #1, #16).
 * 페이지가 메인(/)에도, 게임별 주소(/hotspot/)에도 있으므로 페이지 기준 상대경로 대신
 * 이 모듈의 위치(src/config.js)를 기준으로 저장소 루트(= 배포 루트)를 구한다.
 * Next.js로 옮기면 public/이 /로 서빙되므로 DATA_BASE · ASSET_BASE 두 줄만 바꾼다.
 */
const ROOT = new URL('../', import.meta.url);

export const DATA_BASE = new URL('public/data/', ROOT).href;
export const ASSET_BASE = new URL('public/assets/', ROOT).href;

/** 메인(허브) 주소 */
export const HUB_URL = ROOT.href;

/** 게임별 바로가기 주소 — 예: …/TouchLive/hotspot/ @param {string} gameId */
export const gameUrl = (gameId) => new URL(`${encodeURIComponent(gameId)}/`, ROOT).href;
