// @ts-check
/**
 * Phase 1 어댑터 — GitHub Pages에 올라간 정적 JSON을 읽는다.
 * 브라우저에서 공공 API를 직접 부르지 않는다(CLAUDE.md 9장).
 */
import { ASSET_BASE, DATA_BASE } from '../config.js';

export class StaticJsonAdapter {
  /** 실시간 데이터는 브라우저 캐시를 늘 재검증한다(새 배포를 놓치지 않게). @param {string} name */
  loadData(name) {
    return getJson(`${DATA_BASE}${name}.json`, 'no-cache');
  }

  /** @param {string} file */
  loadAsset(file) {
    return getJson(`${ASSET_BASE}${file}`, 'default');
  }
}

/** @param {string} url @param {RequestCache} cache */
async function getJson(url, cache) {
  const res = await fetch(url, { cache });
  if (!res.ok) throw new Error(`${url}을(를) 불러오지 못했습니다 (HTTP ${res.status})`);
  return res.json();
}
