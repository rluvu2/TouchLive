// @ts-check
/**
 * 경로 설정 — 한 곳에만 둔다(해석 결정 #1).
 * 저장소 루트를 그대로 서빙하므로 페이지(index.html · play.html) 기준 상대경로다.
 * fetch()의 상대경로는 모듈 파일이 아니라 페이지 URL 기준으로 풀린다.
 * Next.js로 옮기면 public/이 /로 서빙되므로 아래 두 줄만 바꾼다.
 */
export const DATA_BASE = './public/data/';
export const ASSET_BASE = './public/assets/';

export const HUB_URL = './index.html';

/** @param {string} gameId */
export const playUrl = (gameId) => `./play.html?game=${encodeURIComponent(gameId)}`;
