// @ts-check
/**
 * 화면 꺼짐 방지(Screen Wake Lock API) — 폰을 테이블에 두고 판 사이를 기다려도 화면이 꺼지지 않게 한다.
 * - 지원: Android Chrome 84+, iOS Safari 16.4+. HTTPS 또는 localhost에서만 동작한다
 *   (같은 Wi-Fi의 http:// 주소로 접속하면 브라우저가 이 기능을 내주지 않는다).
 * - 탭을 벗어나거나 화면이 꺼지면 브라우저가 잠금을 푼다 → 다시 보이면 다시 건다.
 * - 첫 요청이 거절되면(절전 모드, 사용자 탭이 필요한 브라우저 등) 다음 탭·클릭 때 다시 시도한다.
 * - 상태를 <html data-wake-lock="on | off | unsupported">로 남긴다(실기기 확인용).
 */

/**
 * @typedef {EventTarget & { release: () => Promise<void> }} WakeLockSentinelLike
 * @typedef {{ request: (type: 'screen') => Promise<WakeLockSentinelLike> }} WakeLockLike
 */

/**
 * @param {{ nav?: Navigator, doc?: Document }} [deps] 테스트에서 가짜를 넣는다
 * @returns {() => void} 해제 함수
 */
export function keepScreenOn(deps = {}) {
  const nav = deps.nav ?? navigator;
  const doc = deps.doc ?? document;
  const root = doc.documentElement;
  /** @type {WakeLockLike | undefined} */
  const wakeLock = /** @type {any} */ (nav).wakeLock;
  if (!wakeLock || typeof wakeLock.request !== 'function') {
    root.dataset.wakeLock = 'unsupported';
    return () => {};
  }

  /** @type {WakeLockSentinelLike | null} */
  let sentinel = null;
  let pending = false;
  let stopped = false;

  async function acquire() {
    if (stopped || sentinel || pending || doc.visibilityState !== 'visible') return;
    pending = true;
    try {
      const s = await /** @type {WakeLockLike} */ (wakeLock).request('screen');
      if (stopped) {
        await s.release();
        return;
      }
      sentinel = s;
      root.dataset.wakeLock = 'on';
      s.addEventListener('release', () => {
        if (sentinel === s) sentinel = null;
        if (!stopped) root.dataset.wakeLock = 'off';
      });
    } catch {
      root.dataset.wakeLock = 'off'; // 거절됨 — 다음 기회에 다시 시도한다
    } finally {
      pending = false;
    }
  }

  const onVisibility = () => {
    if (doc.visibilityState === 'visible') void acquire();
  };
  const onGesture = () => void acquire();
  doc.addEventListener('visibilitychange', onVisibility);
  doc.addEventListener('click', onGesture, true);
  doc.addEventListener('touchend', onGesture, true);
  void acquire();

  return () => {
    stopped = true;
    doc.removeEventListener('visibilitychange', onVisibility);
    doc.removeEventListener('click', onGesture, true);
    doc.removeEventListener('touchend', onGesture, true);
    const s = sentinel;
    sentinel = null;
    root.dataset.wakeLock = 'off';
    if (s) void s.release().catch(() => {});
  };
}
