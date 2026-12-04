// @ts-check
/**
 * 애드센스 광고 자리 — 허브 하단 한 자리뿐이다(해석 결정 #26).
 * 게임 화면(hotspot/ · crowd-mix/ · gas-sniper/ · play.html)과 개인정보처리방침에는 넣지 않는다 —
 * 여럿이 손가락을 올린 채 버티는 화면이라 오클릭이 무효 클릭이 되어 계정이 제재받을 수 있다.
 * 새로고침 · 클릭을 유도하는 동작은 넣지 않는다. 자동 광고는 계정에서 꺼 두었다.
 * 외부 스크립트는 사용자가 승인한 adsbygoogle.js 하나뿐이다(CLAUDE.md 10장).
 */
import { ADSENSE_CLIENT } from '../config.js';

/** @typedef {import('../engine/types.js').TrackFn} TrackFn */
/** @typedef {import('../analytics/analytics.js').AdMode} AdMode */
/** @typedef {'filled' | 'unfilled' | 'blocked' | 'timeout'} AdStatus */

const SCRIPT_BASE = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';
const SCRIPT_SRC = `${SCRIPT_BASE}?client=${encodeURIComponent(ADSENSE_CLIENT)}`;
const STATUS_TIMEOUT_MS = 10_000;
const VIEW_RATIO = 0.5;
const PLACEHOLDER_TEXT = '광고 자리 — 로컬에서는 광고를 부르지 않아요';

/**
 * 광고 자리를 단다.
 * - live: 스크립트를 한 번만 넣고(crossorigin="anonymous") adsbygoogle.push({})를 부른다.
 * - placeholder(로컬): 점선 상자만 보인다. 광고 스크립트를 부르지 않는다.
 * - off(자동화 브라우저): 광고 자리를 없앤다.
 * 측정: ins[data-ad-status]가 filled · unfilled가 되면 ad_slot_status를 한 번 보낸다(unfilled면 자리를 숨긴다).
 * 스크립트가 막히면(광고 차단기) blocked를 보내고 자리를 숨기고, 10초 안에 상태가 없으면 timeout을 보낸다.
 * 자리가 50% 보이면 ad_slot_view를 한 번 보낸다(상태를 안 뒤에).
 * @param {HTMLElement} aside 광고 자리(.ad-slot) — 안에 ins.adsbygoogle이 있다
 * @param {{ slot: string, name: string, track: TrackFn, mode: AdMode }} o
 *   slot: 광고 단위 id(data-ad-slot) · name: 측정용 자리 이름(ad_slot, 예: 'hub_bottom')
 */
export function mountAdSlot(aside, { slot, name, track, mode }) {
  if (mode === 'off') {
    aside.remove();
    return;
  }
  const ins = /** @type {HTMLElement | null} */ (aside.querySelector('ins.adsbygoogle'));
  if (mode === 'placeholder') {
    const box = document.createElement('div');
    box.className = 'ad-placeholder';
    box.textContent = PLACEHOLDER_TEXT;
    if (ins) ins.replaceWith(box);
    else aside.append(box);
    return;
  }
  if (!ins) return;
  ins.dataset.adClient = ADSENSE_CLIENT;
  ins.dataset.adSlot = slot;

  /** 처음 알게 된 상태 — ad_slot_view에 붙인다 @type {AdStatus | null} */
  let status = null;
  let finalSent = false;
  let seen = false;
  let viewSent = false;

  const sendView = () => {
    if (viewSent || !seen || !status) return;
    viewSent = true;
    io?.disconnect();
    track('ad_slot_view', { ad_slot: name, ad_status: status });
  };

  /** @param {AdStatus} s */
  const settle = (s) => {
    if (s === 'unfilled' || s === 'blocked') aside.hidden = true; // 빈 자리를 남기지 않는다
    if (s === 'timeout') {
      if (status) return;
    } else {
      if (finalSent) return;
      finalSent = true;
      clearTimeout(timer);
      mo.disconnect();
    }
    status ??= s;
    track('ad_slot_status', { ad_slot: name, ad_status: s });
    sendView();
  };

  const mo = new MutationObserver(() => {
    const s = ins.dataset.adStatus;
    if (s === 'filled' || s === 'unfilled') settle(s);
  });
  mo.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
  const timer = setTimeout(() => settle('timeout'), STATUS_TIMEOUT_MS);

  let script = /** @type {HTMLScriptElement | null} */ (document.querySelector(`script[src^="${SCRIPT_BASE}"]`));
  if (!script) {
    script = document.createElement('script');
    script.async = true;
    script.src = SCRIPT_SRC;
    script.crossOrigin = 'anonymous';
    document.head.append(script);
  }
  script.addEventListener('error', () => settle('blocked'), { once: true });

  const w = /** @type {any} */ (window);
  try {
    (w.adsbygoogle = w.adsbygoogle || []).push({});
  } catch (e) {
    console.warn('[ads]', e);
  }

  const io =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting && e.intersectionRatio >= VIEW_RATIO)) {
              seen = true;
              sendView();
            }
          },
          { threshold: [VIEW_RATIO] },
        )
      : null;
  io?.observe(aside);
}
