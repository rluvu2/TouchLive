// @ts-check
/**
 * 웹 바이탈 — 라이브러리 없이 PerformanceObserver(buffered)로 직접 잰다(해석 결정 #26).
 * LCP · CLS · INP · FCP · TTFB를 재고, 페이지가 숨거나 닫힐 때(onPageHide — 한 페이지에 한 번) 지표마다 web_vitals 하나를 보낸다.
 * 브라우저가 지원하지 않는 지표는 건너뛴다(사파리는 LCP · INP · CLS가 없다).
 * 등급 기준은 web.dev Core Web Vitals 임곗값이다.
 * import 시점에 window · document · performance를 건드리지 않는다(Node 테스트가 순수 함수를 import한다).
 */

/** @typedef {import('../engine/types.js').TrackFn} TrackFn */
/** @typedef {'LCP' | 'CLS' | 'INP' | 'FCP' | 'TTFB'} VitalName */
/** @typedef {'good' | 'needs-improvement' | 'poor'} VitalRating */
/** @typedef {{ value: number, startTime: number, hadRecentInput?: boolean }} LayoutShiftLike */

/** 지표별 [좋음 상한, 개선 필요 상한] — 이 값과 같으면 아래 등급이다(web-vitals와 같은 경계) */
export const VITAL_THRESHOLDS = Object.freeze({
  LCP: /** @type {const} */ ([2500, 4000]),
  CLS: /** @type {const} */ ([0.1, 0.25]),
  INP: /** @type {const} */ ([200, 500]),
  FCP: /** @type {const} */ ([1800, 3000]),
  TTFB: /** @type {const} */ ([800, 1800]),
});

const INP_DURATION_THRESHOLD_MS = 40; // 이보다 짧은 이벤트는 브라우저가 넘기지 않는다
const INP_PER_INTERACTIONS = 50; // 상호작용 50개마다 가장 느린 것을 하나씩 건너뛴다(≈ 98퍼센타일)
const CLS_GAP_MS = 1000; // 세션 창: 이동 사이 간격 1초 미만
const CLS_WINDOW_MS = 5000; //         창 길이 5초 미만

/**
 * 등급 — good / needs-improvement / poor.
 * @param {VitalName} name @param {number} value ms(CLS는 점수)
 * @returns {VitalRating}
 */
export function rateVital(name, value) {
  const t = VITAL_THRESHOLDS[name];
  if (!t) throw new Error(`알 수 없는 지표: ${name}`);
  if (value <= t[0]) return 'good';
  if (value <= t[1]) return 'needs-improvement';
  return 'poor';
}

/**
 * CLS — 세션 창(이동 간격 1초 미만 · 창 길이 5초 미만) 가운데 합이 가장 큰 값. 입력 직후의 이동(hadRecentInput)은 뺀다.
 * @param {readonly LayoutShiftLike[]} shifts
 */
export function clsFromShifts(shifts) {
  const list = shifts.filter((s) => !s.hadRecentInput && Number.isFinite(s.value) && Number.isFinite(s.startTime)).sort((a, b) => a.startTime - b.startTime);
  let best = 0;
  let sum = 0;
  let first = -Infinity;
  let last = -Infinity;
  for (const s of list) {
    if (s.startTime - last < CLS_GAP_MS && s.startTime - first < CLS_WINDOW_MS) {
      sum += s.value;
    } else {
      sum = s.value;
      first = s.startTime;
    }
    last = s.startTime;
    if (sum > best) best = sum;
  }
  return best;
}

/**
 * INP — 상호작용별 가장 긴 지연(interactionId별 최대 duration)에서 고른다.
 * 50개 미만이면 그중 최대값, 50개 이상이면 50개마다 가장 느린 것을 하나씩 건너뛴 값(≈ 98퍼센타일).
 * @param {readonly number[]} durations 상호작용마다 하나
 * @param {number} [count] 전체 상호작용 수(40ms 미만이라 durations에 없는 것까지). 기본은 durations 길이
 * @returns {number | null} 상호작용이 없으면 null
 */
export function inpFromDurations(durations, count = durations.length) {
  const sorted = durations.filter((d) => Number.isFinite(d) && d >= 0).sort((a, b) => b - a);
  if (sorted.length === 0) return null;
  const skip = Math.floor(Math.max(count, sorted.length) / INP_PER_INTERACTIONS);
  return sorted[Math.min(sorted.length - 1, skip)];
}

/** 보낼 값 — ms는 정수, CLS는 소수 셋째 자리 @param {VitalName} name @param {number} value */
export const vitalValue = (name, value) => (name === 'CLS' ? Math.round(value * 1000) / 1000 : Math.round(value));

/**
 * 지표를 재기 시작한다. 보내는 것은 onPageHide 때 한 번이다.
 * @param {{ track: TrackFn, onPageHide: (cb: () => void) => void }} deps
 */
export function observeWebVitals({ track, onPageHide }) {
  if (typeof PerformanceObserver !== 'function' || typeof performance === 'undefined') return;
  const supported = PerformanceObserver.supportedEntryTypes ?? [];
  const navEntry = /** @type {PerformanceNavigationTiming | undefined} */ (performance.getEntriesByType?.('navigation')[0]);
  const activationStart = /** @type {any} */ (navEntry)?.activationStart ?? 0; // 미리 렌더링된 페이지는 보이기 시작한 때부터 잰다
  /** 숨겨진 채 시작한 페이지(백그라운드 탭)의 LCP · FCP는 세지 않는다 */
  let firstHidden = document.visibilityState === 'hidden' ? 0 : Infinity;
  window.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'hidden') firstHidden = Math.min(firstHidden, performance.now());
    },
    { capture: true, passive: true },
  );

  /** @type {{ po: PerformanceObserver, handle: (entries: PerformanceEntryList) => void }[]} */
  const observers = [];
  /**
   * @param {string} type @param {(entries: PerformanceEntryList) => void} handle @param {Record<string, unknown>} [extra]
   * @returns {PerformanceObserver | null}
   */
  const observe = (type, handle, extra = {}) => {
    if (!supported.includes(type)) return null;
    try {
      const po = new PerformanceObserver((list) => handle(list.getEntries()));
      po.observe(/** @type {PerformanceObserverInit} */ ({ type, buffered: true, ...extra }));
      observers.push({ po, handle });
      return po;
    } catch {
      return null;
    }
  };
  /** @param {number} t */
  const sinceActivation = (t) => Math.max(t - activationStart, 0);

  // LCP — 첫 입력이나 숨김 전의 마지막 값
  /** @type {number | null} */
  let lcp = null;
  let lcpDone = false;
  /** @param {PerformanceEntryList} entries */
  const onLcp = (entries) => {
    if (lcpDone) return;
    for (const e of entries) if (e.startTime < firstHidden) lcp = sinceActivation(e.startTime);
  };
  const lcpPo = observe('largest-contentful-paint', onLcp);
  if (lcpPo) {
    const stop = () => {
      if (lcpDone) return;
      onLcp(lcpPo.takeRecords());
      lcpDone = true;
    };
    for (const type of ['keydown', 'pointerdown']) window.addEventListener(type, stop, { capture: true, passive: true, once: true });
  }

  // FCP
  /** @type {number | null} */
  let fcp = null;
  observe('paint', (entries) => {
    for (const e of entries) if (e.name === 'first-contentful-paint' && e.startTime < firstHidden) fcp = sinceActivation(e.startTime);
  });

  // CLS
  /** @type {LayoutShiftLike[]} */
  const shifts = [];
  const clsPo = observe('layout-shift', (entries) => {
    for (const e of entries) {
      const s = /** @type {any} */ (e);
      shifts.push({ value: s.value, startTime: s.startTime, hadRecentInput: s.hadRecentInput });
    }
  });

  // INP — interactionId별 최대 지연
  /** @type {Map<number, number>} */
  const interactions = new Map();
  /** @param {PerformanceEntryList} entries */
  const onEvent = (entries) => {
    for (const e of entries) {
      const id = /** @type {any} */ (e).interactionId;
      if (id) interactions.set(id, Math.max(interactions.get(id) ?? 0, e.duration));
    }
  };
  const inpPo = observe('event', onEvent, { durationThreshold: INP_DURATION_THRESHOLD_MS });
  if (inpPo) observe('first-input', onEvent); // 첫 상호작용은 40ms보다 짧아도 센다

  // TTFB — 문서 응답의 첫 바이트
  /** @type {number | null} */
  let ttfb = null;
  observe('navigation', (entries) => {
    const nav = /** @type {PerformanceNavigationTiming | undefined} */ (entries[0]);
    if (nav && nav.responseStart > 0 && nav.responseStart <= performance.now()) ttfb = sinceActivation(nav.responseStart);
  });

  /** @param {VitalName} name @param {number | null} value */
  const send = (name, value) => {
    if (value === null || !Number.isFinite(value)) return;
    track('web_vitals', { metric_name: name, metric_value: vitalValue(name, value), metric_rating: rateVital(name, value) });
  };

  onPageHide(() => {
    for (const { po, handle } of observers) handle(po.takeRecords()); // 아직 콜백으로 오지 않은 항목까지
    if (lcpPo) send('LCP', lcp);
    if (clsPo) send('CLS', clsFromShifts(shifts));
    if (inpPo && interactions.size > 0) {
      const count = /** @type {any} */ (performance).interactionCount;
      send('INP', inpFromDurations([...interactions.values()], typeof count === 'number' ? count : interactions.size));
    }
    send('FCP', fcp);
    send('TTFB', ttfb);
  });
}
