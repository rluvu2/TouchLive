// @ts-check
/**
 * 데이터 어댑터 인터페이스 — 게임 코드는 이것에만 의존한다(CLAUDE.md 4장).
 * 어떤 어댑터를 쓸지는 createDataAdapter() 한 곳에서만 정한다.
 * Phase 2 전환은 여기서 LiveApiAdapter를 돌려주는 것으로 끝나야 한다(게임 코드 수정 0줄).
 */
import { StaticJsonAdapter } from './staticJsonAdapter.js';

/**
 * @typedef {Object} DataAdapter
 * @property {(name: string) => Promise<any>} loadData    실시간 데이터(public/data/<name>.json, 배포 워크플로가 갱신 · 커밋하지 않음)
 * @property {(file: string) => Promise<any>} loadAsset   정적 자산(public/assets/<file>)
 */

/** @returns {DataAdapter} */
export function createDataAdapter() {
  return new StaticJsonAdapter();
}
