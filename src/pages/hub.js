// @ts-check
/**
 * 허브(index.html) — 라이브 티커와 준비 중 카드, 하단 광고 자리 한 곳.
 * 티커는 장소별 수치를 보이지 않는다(미결 #2 기본안: 갱신 시각과 등급별 장소 수만 — MAX/MIN 정답 힌트 방지).
 * 기름값(gas-sniper)도 가격 없이 반영 시각과 주유소 수만 보인다.
 * 측정(해석 결정 #26): 카드 선택 · 스크롤 깊이 · 섹션 노출 · 데이터 상태 · 광고 자리. 리스너는 passive이고 화면을 바꾸지 않는다.
 */
import { mountAdSlot } from '../ads/adsense.js';
import { createDataAdapter } from '../adapters/dataAdapter.js';
import { initAnalytics, track } from '../analytics/analytics.js';
import { ADSENSE_HUB_SLOT } from '../config.js';
import { formatCount, formatStamp } from '../renderers/format.js';

/** @typedef {import('../engine/types.js').DataMeta} DataMeta */
/** @typedef {import('../engine/types.js').GasMeta} GasMeta */

const TOAST_MS = 2400;
const SCROLL_MARKS = [25, 50, 75]; // 90%는 GA4 향상된 측정이 보낸다
const SECTION_VIEW_SHARE = 0.5;
const adapter = createDataAdapter();

/** @param {string} id */
const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const mode = initAnalytics({ pageType: 'hub' });
void initTicker();
initSoonCards();
initCardTracking();
initAd();
initSectionViews(); // 광고 자리를 단 뒤에(자동화 브라우저에서는 자리가 없어진다)
initScrollDepth();

async function initTicker() {
  const status = byId('ticker-status');
  const label = byId('ticker-label');
  /** @type {Promise<GasMeta | null>} 기름값 메타는 없어도 된다(첫 수집 전) */
  const gasMeta = adapter.loadData('gas_meta').catch(() => null);
  void gasMeta.then((gas) => trackDataStatus('gas_meta', gas));
  /** @type {DataMeta | null} */
  const meta = await adapter.loadData('meta').catch(() => null);
  trackDataStatus('meta', meta);
  try {
    if (!meta) throw new Error('meta.json 없음');
    const sample = meta.source === 'sample';
    status.dataset.state = sample ? 'sample' : 'live';
    label.textContent = sample ? 'SAMPLE' : 'LIVE';
    const lv = meta.levelCounts ?? {};
    const parts = [
      `${formatStamp(meta.updatedAt)} 갱신`,
      `서울 주요 ${meta.placeCount}곳 실시간 관측`,
      `붐빔 ${lv['붐빔'] ?? 0} · 약간 붐빔 ${lv['약간 붐빔'] ?? 0} · 보통 ${lv['보통'] ?? 0} · 여유 ${lv['여유'] ?? 0}곳`,
    ];
    if (sample) parts.unshift('샘플 데이터(실제 값 아님)');
    const gas = await gasMeta;
    if (gas?.updatedAt && Number.isFinite(gas.stationCount)) {
      parts.push(`기름값 ${formatStamp(gas.updatedAt)} 반영 · 서울 주유소 ${formatCount(gas.stationCount)}곳${gas.source === 'sample' ? '(샘플)' : ''}`);
    }
    setTicker(parts.join('   ◆   '), true);
  } catch {
    status.dataset.state = 'standby';
    label.textContent = 'STANDBY';
    setTicker('데이터 수신 대기 중 — 아직 수집된 실시간 데이터가 없습니다', false);
  }
}

/**
 * 티커가 읽은 데이터의 상태 — 받지 못했으면 data_source none.
 * @param {'meta' | 'gas_meta'} dataset @param {{ updatedAt?: string, source?: string } | null} m
 */
function trackDataStatus(dataset, m) {
  const t = m?.updatedAt ? Date.parse(m.updatedAt) : Number.NaN;
  const ok = Number.isFinite(t) && (m?.source === 'live' || m?.source === 'sample');
  track('data_status', {
    dataset,
    data_source: ok ? m?.source : 'none',
    data_age_min: ok ? Math.round((Date.now() - t) / 60_000) : undefined,
    data_ok: ok,
  });
}

/** @param {string} text @param {boolean} moving */
function setTicker(text, moving) {
  const line = byId('ticker-text');
  const copies = moving ? 2 : 1; // 두 벌을 이어 붙여 끊김 없이 흐르게
  line.replaceChildren(
    ...Array.from({ length: copies }, (_, i) => {
      const span = document.createElement('span');
      span.textContent = text;
      if (i > 0) span.setAttribute('aria-hidden', 'true');
      return span;
    }),
  );
  line.classList.toggle('is-moving', moving);
}

function initSoonCards() {
  const toast = byId('toast');
  let timer = 0;
  for (const card of document.querySelectorAll('[data-soon]')) {
    card.addEventListener('click', () => {
      const el = /** @type {HTMLElement} */ (card);
      const phase = el.dataset.phase === '3' ? 'Phase 3 LABS' : 'Phase 2';
      toast.textContent = `🚧 ${el.dataset.soon} — ${phase}에서 열립니다`;
      toast.hidden = false;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        toast.hidden = true;
      }, TOAST_MS);
    });
  }
}

/** 카드 선택 — position은 덱(섹션) 안에서 1부터 */
function initCardTracking() {
  for (const card of document.querySelectorAll('[data-content-id]')) {
    const el = /** @type {HTMLElement} */ (card);
    el.addEventListener(
      'click',
      () => {
        const deck = el.closest('[data-track-section]');
        const cards = deck ? Array.from(deck.querySelectorAll('[data-content-id]')) : [el];
        track('select_content', { content_type: el.dataset.contentType, content_id: el.dataset.contentId, position: cards.indexOf(el) + 1 });
      },
      { passive: true },
    );
  }
}

function initAd() {
  const aside = /** @type {HTMLElement | null} */ (document.querySelector('.ad-slot'));
  if (aside) mountAdSlot(aside, { slot: ADSENSE_HUB_SLOT, name: 'hub_bottom', track, mode: mode.ads });
}

/**
 * 섹션 노출 — 섹션의 절반이 보이거나, 화면보다 긴 섹션이면 화면의 절반을 채울 때 한 번.
 */
function initSectionViews() {
  if (typeof IntersectionObserver !== 'function') return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const viewH = e.rootBounds?.height ?? window.innerHeight;
        if (e.intersectionRatio < SECTION_VIEW_SHARE && e.intersectionRect.height < viewH * SECTION_VIEW_SHARE) continue;
        io.unobserve(e.target);
        track('section_view', { section: /** @type {HTMLElement} */ (e.target).dataset.trackSection });
      }
    },
    { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
  );
  for (const el of document.querySelectorAll('[data-track-section]')) io.observe(el);
}

/** 스크롤 깊이 25 · 50 · 75% — 화면 아래 끝이 문서 높이의 그 비율에 닿으면 한 번씩 */
function initScrollDepth() {
  const sent = new Set();
  const onScroll = () => {
    const height = document.documentElement.scrollHeight;
    if (height <= 0) return;
    const pct = ((window.scrollY + window.innerHeight) / height) * 100;
    for (const mark of SCROLL_MARKS) {
      if (pct >= mark && !sent.has(mark)) {
        sent.add(mark);
        track('scroll', { percent_scrolled: mark });
      }
    }
    if (sent.size === SCROLL_MARKS.length) window.removeEventListener('scroll', onScroll);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
}
