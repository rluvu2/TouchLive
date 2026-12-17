// @ts-check
/**
 * 순위표(명세 §5.6) — 순위 카드(1위 면제 ~ 꼴찌 당첨) · 세부 수치 · 버튼 3종 · 닫기.
 * 발표의 첫 장면은 손가락 자리의 결과 말풍선(hud.js)이고, 이 패널은 [📋 순위표]를 누를 때만 연다(해석 결정 #25).
 * 순위는 scoringEngine이 정했다. 여기서는 보여 주고 왜 그렇게 됐는지 설명만 한다.
 * 게임마다 다른 말(제목·값 설명·카드 아랫줄·동점 설명)은 카트리지가 ResultCopy로 넘긴다.
 */
import { formatDiff, formatMetric, formatStamp, rankLabels } from './format.js';

/** @typedef {import('../engine/types.js').RankedEntry} RankedEntry */
/** @typedef {import('../engine/types.js').SpotNode} SpotNode */
/** @typedef {import('../engine/types.js').WinConditionType} WinConditionType */

/**
 * 결과 화면의 게임별 문구.
 * @typedef {Object} ResultCopy
 * @property {string} title                         1위 기준 — 예: "실시간 인구가 가장 많은 곳이 1위"
 * @property {string} note                          값 설명(높이가 낮은 화면에서는 숨는다)
 * @property {string} tieBreak                      1차 값이 같아 2차로 가렸을 때 카드에 적는 말 — 예: "동점 → 2030 인구로 가림"
 * @property {(node: SpotNode) => string[]} details 카드 아랫줄 조각(인구 구간 등). 빈 문자열은 건너뛴다
 */

const PANEL_IN_MS = 350; // 패널이 미끄러져 들어오는 시간(CSS panel-in) — 다 들어온 뒤 '당첨!' 도장을 찍는다

/** @param {string} s */
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class ResultView {
  /**
   * @param {HTMLElement} host
   * @param {{ onNext: () => void, onRetry: () => void, onClose: () => void, homeHref: string }} actions
   * @param {{ toLocal?: (clientX: number, clientY: number) => { x: number, y: number } }} [opts]
   *   toLocal: 화면 좌표 → 무대 좌표(무대가 돌아가 있을 수 있다 — LandscapeStage.toLocal)
   */
  constructor(host, actions, opts = {}) {
    this.host = host;
    this.actions = actions;
    this.toLocal = opts.toLocal ?? ((/** @type {number} */ x, /** @type {number} */ y) => ({ x, y }));
    this.timer = 0;
    host.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-act]') : null;
      if (!(btn instanceof HTMLButtonElement)) return;
      if (btn.dataset.act === 'next') this.actions.onNext();
      if (btn.dataset.act === 'retry') this.actions.onRetry();
      if (btn.dataset.act === 'close') this.actions.onClose();
    });
    this.attachHeldFingerScroll();
  }

  /**
   * 다른 손가락이 화면에 남아 있어도 순위 목록을 한 손가락으로 넘긴다.
   * 브라우저 스크롤은 화면에 닿은 손가락 전체의 중심이 움직인 만큼만 움직여서, 락온하느라 올려 둔 손가락이 있으면
   * 거의 넘어가지 않는다(2026-12-02 헤드리스 확인 — 손가락 7개 중 하나로 밀면 1/5 남짓). 그때만 미는 손가락을 직접 따라가고,
   * 손가락이 하나뿐이면 브라우저 스크롤(관성 포함)에 맡긴다. 이동은 무대 좌표로 잰다(돌린 무대에서는 화면 가로가 목록 세로).
   */
  attachHeldFingerScroll() {
    /** @type {{ id: number, y: number, top: number, list: HTMLElement } | null} */
    let drag = null;
    /** @param {Touch} t */
    const localY = (t) => this.toLocal(t.clientX, t.clientY).y;
    /** @param {TouchEvent} e */
    const mine = (e) => Array.from(e.changedTouches).find((t) => t.identifier === drag?.id);
    const active = { passive: false };
    this.host.addEventListener(
      'touchstart',
      (e) => {
        if (drag || e.touches.length < 2) return;
        const list = e.target instanceof Element ? e.target.closest('.rank-list') : null;
        if (!(list instanceof HTMLElement)) return;
        const t = e.changedTouches[0];
        e.preventDefault(); // 이 손가락은 브라우저 스크롤에 넘기지 않는다(목록 안에는 누를 버튼이 없다)
        drag = { id: t.identifier, y: localY(t), top: list.scrollTop, list };
      },
      active,
    );
    this.host.addEventListener(
      'touchmove',
      (e) => {
        const t = drag ? mine(e) : undefined;
        if (!drag || !t) return;
        e.preventDefault();
        drag.list.scrollTop = drag.top - (localY(t) - drag.y);
      },
      active,
    );
    /** @param {TouchEvent} e */
    const end = (e) => {
      if (drag && mine(e)) drag = null;
    };
    this.host.addEventListener('touchend', end);
    this.host.addEventListener('touchcancel', end);
  }

  /**
   * 순위표를 연다. 값은 손가락 자리에서 이미 올라갔으므로 최종 값으로 바로 보인다.
   * @param {{ ranked: RankedEntry[], winCondition: WinConditionType, sample: boolean, stale?: boolean, updatedAt?: string, copy: ResultCopy }} o
   *   updatedAt: 데이터 전체 기준 시각 — 머리에 한 번 보인다. stale: 묵은 데이터 — 시각 옆에 '지연'(QA 지침 2.4)
   */
  show(o) {
    clearTimeout(this.timer);
    const labels = rankLabels(o.ranked);
    const rankCount = new Map();
    for (const e of o.ranked) rankCount.set(e.rank, (rankCount.get(e.rank) ?? 0) + 1);
    const scoreCount = new Map();
    for (const e of o.ranked) scoreCount.set(e.score, (scoreCount.get(e.score) ?? 0) + 1);
    const hasLoser = o.ranked.some((e) => e.isLast);

    const cards = o.ranked
      .map((e) => {
        const label = labels.get(e.slot) ?? { rank: `${e.rank}위`, note: '' };
        const badge = `${esc(label.rank)}${label.note ? `<small>${esc(label.note)}</small>` : ''}`;
        const unit = e.node.metricUnit;
        // 조각마다 줄바꿈을 막아 "16,000~18,/000명"처럼 숫자가 쪼개지지 않게 한다.
        const sub = o.copy
          .details(e.node)
          .filter(Boolean)
          .map((part) => `<span class="nw">${esc(part)}</span>`)
          .join(' · ');
        // 타깃과의 차이는 값 아래에 짧게, 동점 설명은 동점일 때만 아랫줄에 — 카드가 길어지지 않게.
        const diff = o.winCondition === 'target_closest' ? `<div class="rank-diff">차이 ${esc(formatDiff(e.score, unit))}</div>` : '';
        const tie = (scoreCount.get(e.score) ?? 0) > 1 ? ((rankCount.get(e.rank) ?? 0) > 1 ? '완전 동률' : o.copy.tieBreak) : '';
        const cls = `rank-card${e.isFirst ? ' is-first' : ''}${e.isLast ? ' is-last' : ''}${tie ? ' has-note' : ''}`;
        return `
        <li class="${cls}" style="--c: var(--player-${e.slot + 1})">
          <div class="rank-badge">${badge}</div>
          <div class="rank-main">
            <div class="rank-place"><span class="rank-chip">P${e.slot + 1}</span><span class="rank-name">${esc(e.node.label)}</span></div>
            <div class="rank-sub">${sub}</div>
          </div>
          <div class="rank-value"><span class="led">${esc(formatMetric(e.node.metricValue, unit))}</span><small>${esc(unit)}</small>${diff}</div>
          ${tie ? `<div class="rank-note">${esc(tie)}</div>` : ''}
          ${e.isLast ? '<span class="rank-stamp" aria-hidden="true">당첨!</span>' : ''}
        </li>`;
      })
      .join('');

    this.host.hidden = false;
    this.host.innerHTML = `
      <section class="result-panel" aria-label="순위표">
        <header class="result-head">
          <div class="result-top">
            <p class="result-kicker${o.stale ? ' is-stale' : ''}"><span>RESULT${o.updatedAt ? ` · ${esc(formatStamp(o.updatedAt))} 기준` : ''}</span>${o.stale ? '<b class="result-stale">⚠ 지연</b>' : ''}</p>
            <button class="result-close" type="button" data-act="close" aria-label="순위표 닫기">✕</button>
          </div>
          <h2 class="result-title">${esc(hasLoser ? o.copy.title : '전원 동률! 이번 판은 당첨자가 없습니다')}</h2>
          <p class="result-note">${esc(o.copy.note)}</p>
          ${o.sample ? '<p class="result-sample">샘플 데이터(실제 값 아님)</p>' : ''}
        </header>
        <ol class="rank-list">${cards}</ol>
        <div class="result-actions">
          <button class="btn btn-primary" type="button" data-act="next">🎲 다음 판 (새 구역 &amp; 새 룰)</button>
          <button class="btn" type="button" data-act="retry">🔁 같은 구역 재도전</button>
          <a class="btn btn-ghost" href="${esc(this.actions.homeHref)}">🏠 메인 허브</a>
        </div>
      </section>`;

    const panel = /** @type {HTMLElement} */ (this.host.querySelector('.result-panel'));
    const motion = !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    // 패널이 다 들어오면 '당첨!' 도장을 찍고, 꼴찌 카드가 목록 아래에 가려 있으면 보이도록 내린다.
    this.timer = setTimeout(
      () => {
        panel.classList.add('is-done');
        const list = /** @type {HTMLElement | null} */ (panel.querySelector('.rank-list'));
        const loser = /** @type {HTMLElement | null} */ (panel.querySelector('.rank-card.is-last'));
        if (list && loser) {
          const bottom = loser.offsetTop - list.offsetTop + loser.offsetHeight;
          if (bottom > list.scrollTop + list.clientHeight) list.scrollTo({ top: bottom - list.clientHeight + 4, behavior: motion ? 'smooth' : 'auto' });
        }
      },
      motion ? PANEL_IN_MS : 0,
    );
  }

  hide() {
    clearTimeout(this.timer);
    this.host.hidden = true;
    this.host.replaceChildren();
  }
}
