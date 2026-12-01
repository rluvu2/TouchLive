// @ts-check
/**
 * 게임 페이지 진입점 — 게임마다 주소가 따로 있다(예: …/TouchLive/hotspot/, 해석 결정 #16).
 * 게임 페이지는 <html data-game="hotspot">로 어떤 카트리지를 열지 정하고, 레지스트리(허용 목록)에서 찾아 동적 import한다.
 * 예전 주소(play.html?game=hotspot)로 들어오면 그 게임 주소로 보낸다.
 */
import { createDataAdapter } from '../adapters/dataAdapter.js';
import { findCartridge } from '../cartridges/registry.js';
import { HUB_URL, gameUrl } from '../config.js';
import { keepScreenOn } from './screenWakeLock.js';

const root = /** @type {HTMLElement} */ (document.getElementById('app'));

// 화면 전역 가드 — 2.5초 홀드와 부딪히는 기본 동작(CLAUDE.md 7장)
const stop = (/** @type {Event} */ e) => e.preventDefault();
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, stop, { passive: false });
document.addEventListener('contextmenu', stop);
document.addEventListener('dblclick', stop, { passive: false });

void main();

async function main() {
  const fixed = document.documentElement.dataset.game ?? null;
  const id = fixed ?? new URLSearchParams(location.search).get('game');
  const entry = findCartridge(id);
  if (!entry || !id) {
    fail(`알 수 없는 게임입니다: ${id ?? '(없음)'}`);
    return;
  }
  if (!fixed) {
    location.replace(gameUrl(id)); // 예전 주소 → 게임 주소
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
