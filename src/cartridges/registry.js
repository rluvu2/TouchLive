// @ts-check
/**
 * 카트리지 레지스트리(허용 목록) — play.html?game=<id>는 여기 있는 id만 연다.
 * 쿼리 문자열로 임의 경로를 import하지 않는다(CLAUDE.md 4장).
 */

/**
 * @typedef {Object} CartridgeModule
 * @property {(root: HTMLElement, ctx: { adapter: import('../adapters/dataAdapter.js').DataAdapter }) => Promise<void>} mount
 */

/**
 * @typedef {Object} CartridgeEntry
 * @property {string} title
 * @property {() => Promise<CartridgeModule>} load
 */

/** @type {Readonly<Record<string, CartridgeEntry>>} */
export const CARTRIDGES = Object.freeze({
  hotspot: { title: '서울 핫플 실시간 인구 내기', load: () => import('./hotspot/hotspotGame.js') },
  'crowd-mix': { title: '서울 핫플 인구 구성 내기', load: () => import('./crowd-mix/crowdMixGame.js') },
  'gas-sniper': { title: '서울 주유소 기름값 내기', load: () => import('./gas-sniper/gasSniperGame.js') },
});

/** @param {string | null} id */
export function findCartridge(id) {
  return id !== null && Object.prototype.hasOwnProperty.call(CARTRIDGES, id) ? CARTRIDGES[id] : null;
}
