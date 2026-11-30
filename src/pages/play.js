// @ts-check
/**
 * 플레이(play.html) — ?game=<id>를 레지스트리(허용 목록)에서 찾아 카트리지를 동적 import한다.
 */
import { createDataAdapter } from '../adapters/dataAdapter.js';
import { findCartridge } from '../cartridges/registry.js';
import { HUB_URL } from '../config.js';
import { keepScreenOn } from './screenWakeLock.js';

const root = /** @type {HTMLElement} */ (document.getElementById('app'));

// 화면 전역 가드 — 2.5초 홀드와 부딪히는 기본 동작(CLAUDE.md 7장)
const stop = (/** @type {Event} */ e) => e.preventDefault();
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, stop, { passive: false });
document.addEventListener('contextmenu', stop);
document.addEventListener('dblclick', stop, { passive: false });

void main();

async function main() {
  const id = new URLSearchParams(location.search).get('game');
  const entry = findCartridge(id);
  if (!entry) {
    fail(`알 수 없는 게임입니다: ${id ?? '(없음)'}`);
    return;
  }
  document.title = `TOUCH LIVE · ${entry.title}`;
  keepScreenOn(); // 판 사이에 폰을 내려 둬도 화면이 꺼지지 않게
  try {
    const mod = await entry.load();
    await mod.mount(root, { adapter: createDataAdapter() });
  } catch (e) {
    console.error(e);
    fail('게임을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
}

/** @param {string} message */
function fail(message) {
  root.innerHTML = `
    <div class="fatal" data-ui>
      <p class="fatal-title">⚠ 게임을 열 수 없습니다</p>
      <p class="fatal-msg"></p>
      <div class="fatal-actions"><a class="btn btn-primary" href="${HUB_URL}">🏠 메인 허브</a></div>
    </div>`;
  /** @type {HTMLElement} */ (root.querySelector('.fatal-msg')).textContent = message;
}
