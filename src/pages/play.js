// @ts-check
/**
 * 게임 페이지 진입점 — 게임마다 주소가 따로 있다(예: …/TouchLive/hotspot/, 해석 결정 #16).
 * 게임 페이지는 <html data-game="hotspot">로 어떤 카트리지를 열지 정하고, 레지스트리(허용 목록)에서 찾아 동적 import한다.
 * 예전 주소(play.html?game=hotspot)로 들어오면 그 게임 주소로 보낸다.
 * 측정(해석 결정 #26)은 진짜 게임 페이지에서만 켠다 — 예전 주소의 리다이렉트에서는 켜지 않는다. 게임 화면에는 광고가 없다.
 */
import { createDataAdapter } from '../adapters/dataAdapter.js';
import { initAnalytics, onPageHide, track, trackError } from '../analytics/analytics.js';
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
  if (fixed && entry) initAnalytics({ pageType: 'game', gameId: fixed });
  if (!entry || !id) {
    fail(`알 수 없는 게임입니다: ${id ?? '(없음)'}`);
    return;
  }
  if (!fixed) {
    location.replace(gameUrl(id)); // 예전 주소 → 게임 주소
    return;
  }
  document.title = `TOUCH LIVE · ${entry.title}`;
  watchWakeLock();
  keepScreenOn(); // 판 사이에 폰을 내려 둬도 화면이 꺼지지 않게
  try {
    const mod = await entry.load();
    await mod.mount(root, { adapter: createDataAdapter(), track, onPageHide });
  } catch (e) {
    console.error(e);
    fail('게임을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.', e);
  }
}

/** 화면 꺼짐 방지 상태(<html data-wake-lock>)가 바뀔 때 상태마다 한 번 wake_lock을 보낸다 */
function watchWakeLock() {
  const el = document.documentElement;
  const sent = new Set();
  const check = () => {
    const s = el.dataset.wakeLock;
    if (!s || sent.has(s)) return;
    sent.add(s);
    track('wake_lock', { wake_state: s });
  };
  new MutationObserver(check).observe(el, { attributes: true, attributeFilter: ['data-wake-lock'] });
  check();
}

/** @param {string} message @param {unknown} [error] */
function fail(message, error) {
  trackError(error ?? message, true, 'app');
  root.innerHTML = `
    <div class="fatal" data-ui>
      <p class="fatal-title">⚠ 게임을 열 수 없습니다</p>
      <p class="fatal-msg"></p>
      <div class="fatal-actions"><a class="btn btn-primary" href="${HUB_URL}">🏠 메인 허브</a></div>
    </div>`;
  /** @type {HTMLElement} */ (root.querySelector('.fatal-msg')).textContent = message;
  root.querySelector('.fatal-actions a')?.addEventListener('click', () => track('nav_home', { ui_source: 'fatal', game_phase: 'error' }), { passive: true });
}
