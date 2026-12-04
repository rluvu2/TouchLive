// @ts-check
/**
 * 측정(GA4 · gtag.js) — 해석 결정 #26. 이벤트 이름 · 매개변수의 원본은 docs/ANALYTICS.md 카탈로그다(GA4 맞춤 정의와 같아야 한다).
 * - 로컬(localhost · 사설 IP · *.local)과 자동화 브라우저(navigator.webdriver — 헤드리스 점검)에서는 gtag.js를 부르지 않고
 *   이벤트를 console.debug로만 남긴다.
 * - ?ga_debug=1이면 어디서든 측정을 켜고 config에 debug_mode: true를 넣는다(DebugView). 이 값은 sessionStorage에 기억해
 *   게임 주소로 넘어가도 이어지고, ?ga_debug=0이면 지운다. 디버그가 아니면 debug_mode 키를 아예 넣지 않는다(false도 디버그로 잡힌다).
 * - 측정은 게임 흐름 · 화면 · 터치 처리(CLAUDE.md 7장)에 끼어들지 않는다 — 리스너는 passive, preventDefault 없음.
 * - import 시점에 window · document · navigator를 건드리지 않는다(Node 테스트가 순수 함수를 import한다).
 * - 외부 스크립트는 사용자가 승인한 gtag.js 하나뿐이다(CLAUDE.md 10장). GTM 컨테이너는 쓰지 않는다.
 */
import { GA_MEASUREMENT_ID } from '../config.js';
import { observeWebVitals } from './webVitals.js';

/** @typedef {import('../engine/types.js').TrackParams} TrackParams */
/** @typedef {'hub' | 'game' | 'privacy'} PageType */
/** @typedef {'production' | 'local' | 'automation'} AnalyticsEnv */
/** @typedef {'live' | 'placeholder' | 'off'} AdMode */

/**
 * 이 페이지에서 측정 · 광고를 어떻게 할지.
 * @typedef {Object} AnalyticsMode
 * @property {boolean} measure               gtag.js를 불러 GA4로 보낸다
 * @property {boolean} debug                 config에 debug_mode: true(DebugView)
 * @property {AnalyticsEnv} env              local이 automation보다 먼저다(로컬 헤드리스 점검은 local)
 * @property {AdMode} ads                    광고 자리 — live: 애드센스 · placeholder(로컬): 점선 상자 · off(자동화 브라우저): 자리를 없앤다
 * @property {'set' | 'clear' | null} remember  sessionStorage에 할 일(?ga_debug=1 → set, 0 → clear)
 */

export const DEBUG_STORAGE_KEY = 'touchlive:ga_debug';
const DEBUG_PARAM = 'ga_debug';
const GTAG_SRC = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_MEASUREMENT_ID)}`;
const PARAM_MAX_CHARS = 100; // GA4 이벤트 매개변수 값 한도
const MAX_EXCEPTIONS = 5; // 페이지당 exception 이벤트 상한(같은 오류가 반복돼도 이벤트가 쌓이지 않게)

/**
 * 로컬 주소인가 — localhost · 127.x · [::1] · *.local · 사설 IP(10.x · 192.168.x · 172.16~31.x). file://(빈 호스트)도 로컬이다.
 * @param {string} hostname location.hostname
 */
export function isLocalHost(hostname) {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (h === '' || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return true;
  if (h === '[::1]' || h === '::1' || h === '0.0.0.0') return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/**
 * 측정 · 광고 모드 — 순수 함수.
 * @param {{ hostname: string, search: string, webdriver: boolean, stored: string | null }} o
 *   stored: sessionStorage 'touchlive:ga_debug' 값('1' 또는 null)
 * @returns {AnalyticsMode}
 */
export function analyticsMode({ hostname, search, webdriver, stored }) {
  const flag = new URLSearchParams(search).get(DEBUG_PARAM);
  const remember = flag === '1' ? 'set' : flag === '0' ? 'clear' : null;
  const debug = flag === '1' || (flag !== '0' && stored === '1');
  /** @type {AnalyticsEnv} */
  const env = isLocalHost(hostname) ? 'local' : webdriver ? 'automation' : 'production';
  return {
    measure: debug || env === 'production',
    debug,
    env,
    ads: env === 'local' ? 'placeholder' : env === 'automation' ? 'off' : 'live',
    remember,
  };
}

/**
 * 보낼 매개변수만 남긴다 — undefined · null · NaN · ±Infinity를 빼고, 문자열은 100자(코드 포인트)에서 자른다.
 * @param {TrackParams | undefined} params
 * @returns {Record<string, string | number | boolean>}
 */
export function sanitizeParams(params) {
  /** @type {Record<string, string | number | boolean>} */
  const out = {};
  for (const [key, v] of Object.entries(params ?? {})) {
    if (typeof v === 'number') {
      if (Number.isFinite(v)) out[key] = v;
    } else if (typeof v === 'string') {
      out[key] = v.length > PARAM_MAX_CHARS ? Array.from(v).slice(0, PARAM_MAX_CHARS).join('') : v;
    } else if (typeof v === 'boolean') {
      out[key] = v;
    }
  }
  return out;
}

/**
 * @type {{
 *   mode: AnalyticsMode,
 *   base: TrackParams,
 *   exceptions: number,
 *   hideCallbacks: (() => void)[],
 *   hidden: boolean,
 * } | null}
 */
let state = null;

/**
 * 페이지마다 한 번 부른다. 다시 부르면 처음 모드를 그대로 돌려준다.
 * 순서: dataLayer → gtag 함수 → js → user_properties → config → 숨김 · 오류 리스너 → 웹 바이탈 → gtag.js 삽입.
 * @param {{ pageType: PageType, gameId?: string }} o
 * @returns {AnalyticsMode}
 */
export function initAnalytics({ pageType, gameId }) {
  if (state) return state.mode;
  const mode = analyticsMode({
    hostname: location.hostname,
    search: location.search,
    webdriver: navigator.webdriver === true,
    stored: readStored(),
  });
  writeStored(mode.remember);
  state = { mode, base: { page_type: pageType, game_id: gameId }, exceptions: 0, hideCallbacks: [], hidden: false };

  if (mode.measure) {
    const w = /** @type {any} */ (window);
    w.dataLayer = w.dataLayer || [];
    // gtag.js는 arguments 객체 그대로를 읽는다 — 배열로 바꿔 넣으면 동작하지 않는다.
    w.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer.push(arguments);
    };
    w.gtag('js', new Date());
    const props = userProperties();
    if (Object.keys(props).length > 0) w.gtag('set', 'user_properties', props);
    w.gtag(
      'config',
      GA_MEASUREMENT_ID,
      sanitizeParams({
        content_group: pageType === 'game' ? gameId : pageType,
        page_type: pageType,
        game_id: gameId,
        ...(mode.debug ? { debug_mode: true } : {}),
      }),
    );
  } else {
    console.debug(`[analytics] 측정 꺼짐(${mode.env}) — 이벤트는 콘솔에만 남긴다. 켜려면 ?ga_debug=1`);
  }

  // gtag.js가 언로드 때 묶어 보내기 전에 우리 이벤트가 먼저 큐에 들어가도록, 스크립트를 넣기 전에 등록한다.
  listenPageHide();
  listenErrors();
  observeWebVitals({ track, onPageHide });

  if (mode.measure) {
    const s = document.createElement('script');
    s.async = true;
    s.src = GTAG_SRC;
    document.head.append(s);
  }
  return mode;
}

/**
 * 이벤트 하나 — 모든 이벤트에 page_type을, 게임 페이지면 game_id도 붙인다. initAnalytics 전에는 버린다.
 * @param {string} name @param {TrackParams} [params]
 */
export function track(name, params) {
  if (!state) return;
  const p = sanitizeParams({ ...params, ...state.base });
  if (state.mode.measure) /** @type {any} */ (window).gtag('event', name, p);
  if (!state.mode.measure || state.mode.debug) console.debug('[analytics]', name, p);
}

/**
 * 오류 — exception 이벤트(페이지당 최대 5개).
 * @param {unknown} description 메시지 또는 Error
 * @param {boolean} fatal 게임 · 페이지를 쓸 수 없게 된 오류
 * @param {'window' | 'promise' | 'app'} source
 */
export function trackError(description, fatal, source) {
  if (!state || state.exceptions >= MAX_EXCEPTIONS) return;
  state.exceptions++;
  track('exception', { description: errorText(description), fatal, error_source: source });
}

/**
 * 페이지가 숨거나 닫힐 때 한 번 부를 함수(웹 바이탈 · 세션 요약). 이미 숨은 뒤에 등록하면 부르지 않는다.
 * @param {() => void} cb
 */
export function onPageHide(cb) {
  if (state && !state.hidden) state.hideCallbacks.push(cb);
}

// ── 내부 ──

function listenPageHide() {
  /** @param {Event} e */
  const fire = (e) => {
    if (!state || state.hidden) return;
    if (e.type === 'visibilitychange' && document.visibilityState !== 'hidden') return;
    state.hidden = true;
    for (const cb of state.hideCallbacks.splice(0)) {
      try {
        cb();
      } catch (err) {
        console.error(err);
      }
    }
  };
  // window 캡처 단계 — document의 visibilitychange도 window를 거치므로, 나중에 붙는 어떤 리스너보다 먼저 돈다.
  window.addEventListener('visibilitychange', fire, { capture: true, passive: true });
  window.addEventListener('pagehide', fire, { capture: true, passive: true });
}

function listenErrors() {
  window.addEventListener(
    'error',
    (e) => {
      const where = e.filename ? ` (${e.filename.split(/[?#]/)[0].split('/').pop()}:${e.lineno})` : '';
      trackError(`${errorText(e.error ?? e.message)}${where}`, false, 'window');
    },
    { passive: true },
  );
  window.addEventListener('unhandledrejection', (e) => trackError(e.reason, false, 'promise'), { passive: true });
}

/** @param {unknown} v */
function errorText(v) {
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (typeof v === 'string') return v || 'unknown';
  try {
    return String(v);
  } catch {
    return 'unknown';
  }
}

/** 한 번만 보내는 사용자 속성 — 값이 없으면 넣지 않는다 */
function userProperties() {
  const nav = /** @type {any} */ (navigator);
  return sanitizeParams({
    max_touch_points: typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : undefined,
    display_mode: displayMode(),
    device_memory_gb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
    cpu_cores: typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 ? nav.hardwareConcurrency : undefined,
    net_type: typeof nav.connection?.effectiveType === 'string' ? nav.connection.effectiveType : undefined,
  });
}

/** @returns {'standalone' | 'fullscreen' | 'minimal-ui' | 'browser' | undefined} */
function displayMode() {
  if (typeof matchMedia !== 'function') return undefined;
  for (const m of /** @type {const} */ (['standalone', 'fullscreen', 'minimal-ui'])) {
    if (matchMedia(`(display-mode: ${m})`).matches) return m;
  }
  return 'browser';
}

function readStored() {
  try {
    return sessionStorage.getItem(DEBUG_STORAGE_KEY);
  } catch {
    return null; // 저장소가 막힌 브라우저(사생활 보호 모드 등)
  }
}

/** @param {'set' | 'clear' | null} what */
function writeStored(what) {
  try {
    if (what === 'set') sessionStorage.setItem(DEBUG_STORAGE_KEY, '1');
    if (what === 'clear') sessionStorage.removeItem(DEBUG_STORAGE_KEY);
  } catch {
    // 무시 — 이 페이지에서만 디버그가 된다
  }
}
