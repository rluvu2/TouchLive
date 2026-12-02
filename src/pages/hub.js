// @ts-check
/**
 * 허브(index.html) — 라이브 티커와 준비 중 카드.
 * 티커는 장소별 수치를 보이지 않는다(미결 #2 기본안: 갱신 시각과 등급별 장소 수만 — MAX/MIN 정답 힌트 방지).
 * 기름값(gas-sniper)도 가격 없이 반영 시각과 주유소 수만 보인다.
 */
import { createDataAdapter } from '../adapters/dataAdapter.js';
import { formatCount, formatStamp } from '../renderers/format.js';

/** @typedef {import('../engine/types.js').DataMeta} DataMeta */
/** @typedef {import('../engine/types.js').GasMeta} GasMeta */

const TOAST_MS = 2400;
const adapter = createDataAdapter();

/** @param {string} id */
const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

void initTicker();
initSoonCards();

async function initTicker() {
  const status = byId('ticker-status');
  const label = byId('ticker-label');
  /** @type {Promise<GasMeta | null>} 기름값 메타는 없어도 된다(첫 수집 전) */
  const gasMeta = adapter.loadData('gas_meta').catch(() => null);
  try {
    /** @type {DataMeta} */
    const meta = await adapter.loadData('meta');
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

/** @param {string} text @param {boolean} moving */
function setTicker(text, moving) {
  const track = byId('ticker-text');
  const copies = moving ? 2 : 1; // 두 벌을 이어 붙여 끊김 없이 흐르게
  track.replaceChildren(
    ...Array.from({ length: copies }, (_, i) => {
      const span = document.createElement('span');
      span.textContent = text;
      if (i > 0) span.setAttribute('aria-hidden', 'true');
      return span;
    }),
  );
  track.classList.toggle('is-moving', moving);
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
