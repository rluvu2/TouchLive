// @ts-check
/**
 * Phase 1 어댑터 — GitHub Pages에 올라간 정적 JSON을 읽는다.
 * 브라우저에서 공공 API를 직접 부르지 않는다(CLAUDE.md 9장).
 */
import { ASSET_BASE, DATA_BASE } from '../config.js';

export class StaticJsonAdapter {
  /** 실시간 데이터는 캐시를 재검증해서 크론 갱신을 바로 본다. @param {string} name */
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
