// @ts-check
/**
 * 터치 HUD — 회전하는 십자 조준선 + 레이더 파동 + 락온 게이지 + 말풍선(명세 §3, §5.4).
 * 엔진이 낸 상태를 그리기만 한다(해석 결정 #7). 좌표는 모두 화면(client) px다.
 */
import { RULES } from '../engine/rules.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const BUBBLE_MARGIN_PX = 8;
const CROWDED_PLAYERS = 5; // 이 이상이면 조준선을 작게 그린다

/**
 * @typedef {Object} HudPlayer
 * @property {string} key
 * @property {number} slot
 * @property {number} x            포인터 위치
 * @property {number} y
 * @property {number | null} tx    스냅된 마커 위치
 * @property {number | null} ty
 * @property {string} label        스냅된 장소 이름
 */

/**
 * @typedef {Object} HudItem
 * @property {HTMLElement} reticle
 * @property {SVGCircleElement} gauge
 * @property {HTMLElement} tag
 * @property {HTMLElement} bubble
 * @property {HTMLElement} text
 * @property {SVGLineElement} line
 * @property {string} label
 * @property {number} bw
 * @property {number} bh
 */

const RETICLE_SVG = `
<svg class="reticle-cross" viewBox="-60 -60 120 120" aria-hidden="true">
  <circle r="30" class="rc-ring"/>
  <path class="rc-ticks" d="M0 -54V-36M0 36V54M-54 0H-36M36 0H54"/>
  <path class="rc-arcs" d="M-13 -40A42 42 0 0 1 13 -40M40 -13A42 42 0 0 1 40 13M13 40A42 42 0 0 1 -13 40M-40 13A42 42 0 0 1 -40 -13"/>
  <circle r="3" class="rc-core"/>
</svg>`;

export class TouchHud {
  /** @param {HTMLElement} layer 화면 전체를 덮는 레이어(pointer-events: none) */
  constructor(layer) {
    this.layer = layer;
    this.lines = /** @type {SVGSVGElement} */ (document.createElementNS(SVG_NS, 'svg'));
    this.lines.classList.add('hud-lines');
    this.lines.setAttribute('aria-hidden', 'true');
    layer.append(this.lines);
    /** @type {Map<string, HudItem>} */
    this.items = new Map();
  }

  /** @param {HudPlayer} p @returns {HudItem} */
  create(p) {
    const reticle = document.createElement('div');
    reticle.className = 'reticle';
    reticle.innerHTML = `<span class="reticle-pulse"></span><div class="reticle-scale">${RETICLE_SVG}</div>
      <svg class="reticle-gauge" viewBox="-50 -50 100 100" aria-hidden="true"><circle r="44" class="gauge-track"/><circle r="44" class="gauge-fill" pathLength="100" stroke-dasharray="0 100"/></svg>
      <span class="reticle-tag"></span><span class="reticle-locked">LOCKED</span>`;
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = '<span class="bubble-dot"></span><span class="bubble-text"></span>';
    const line = /** @type {SVGLineElement} */ (document.createElementNS(SVG_NS, 'line'));
    this.lines.append(line);
    this.layer.append(reticle, bubble);
    /** @type {HudItem} */
    const item = {
      reticle,
      gauge: /** @type {SVGCircleElement} */ (reticle.querySelector('.gauge-fill')),
      tag: /** @type {HTMLElement} */ (reticle.querySelector('.reticle-tag')),
      bubble,
      text: /** @type {HTMLElement} */ (bubble.querySelector('.bubble-text')),
      line,
      label: '',
      bw: 0,
      bh: 0,
    };
    this.items.set(p.key, item);
    return item;
  }

  /**
   * @param {HudPlayer[]} players @param {number} progress 락온 진행률 0~1 @param {boolean} locked
   * @param {{ top: number, bottom: number }} [area] 말풍선을 놓을 수 있는 세로 범위(상단·하단 HUD 사이)
   */
  render(players, progress, locked, area) {
    const W = this.layer.clientWidth;
    const H = this.layer.clientHeight;
    const minTop = Math.max(BUBBLE_MARGIN_PX, area?.top ?? 0);
    const maxBottom = Math.min(H - BUBBLE_MARGIN_PX, area?.bottom ?? H);
    this.lines.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.layer.classList.toggle('is-crowded', players.length >= CROWDED_PLAYERS);
    const seen = new Set();
    /** 이미 놓은 말풍선 — 서로 겹치면 위아래로 비켜 놓는다 @type {{ x: number, y: number, w: number, h: number }[]} */
    const placed = [];
    for (const p of players) {
      seen.add(p.key);
      const it = this.items.get(p.key) ?? this.create(p);
      const color = `var(--player-${p.slot + 1})`;
      for (const el of [it.reticle, it.bubble]) el.style.setProperty('--c', color);
      it.line.style.stroke = color;
      it.reticle.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      it.reticle.style.setProperty('--p', progress.toFixed(3));
      it.reticle.classList.toggle('is-locked', locked);
      it.gauge.setAttribute('stroke-dasharray', `${(progress * 100).toFixed(1)} 100`);
      it.tag.textContent = `P${p.slot + 1}`;

      // 말풍선: 터치점 위 60px, 화면 밖이면 안쪽으로(명세 §5.4)
      if (it.label !== p.label) {
        it.label = p.label;
        it.text.textContent = `${p.label} 찜`;
        it.bw = it.bubble.offsetWidth;
        it.bh = it.bubble.offsetHeight;
      }
      const bx = Math.min(Math.max(p.x - it.bw / 2, BUBBLE_MARGIN_PX), W - it.bw - BUBBLE_MARGIN_PX);
      const step = it.bh + 4;
      const above = p.y - RULES.BUBBLE_OFFSET_PX - it.bh / 2;
      const below = p.y + RULES.BUBBLE_OFFSET_PX - it.bh / 2;
      const candidates = [above, above - step, below, above - 2 * step, below + step].filter((y) => y >= minTop && y + it.bh <= maxBottom);
      const hits = (/** @type {number} */ y) => placed.some((r) => bx < r.x + r.w && bx + it.bw > r.x && y < r.y + r.h && y + it.bh > r.y);
      const by = candidates.find((y) => !hits(y)) ?? candidates[0] ?? Math.min(Math.max(minTop, above), maxBottom - it.bh);
      placed.push({ x: bx, y: by, w: it.bw, h: it.bh });
      it.bubble.style.transform = `translate(${bx.toFixed(1)}px, ${by.toFixed(1)}px)`;

      // 손가락 → 스냅된 마커
      if (p.tx !== null && p.ty !== null && Math.hypot(p.tx - p.x, p.ty - p.y) > 4) {
        it.line.setAttribute('x1', p.x.toFixed(1));
        it.line.setAttribute('y1', p.y.toFixed(1));
        it.line.setAttribute('x2', p.tx.toFixed(1));
        it.line.setAttribute('y2', p.ty.toFixed(1));
        it.line.style.display = '';
      } else {
        it.line.style.display = 'none';
      }
    }
    for (const [key, it] of this.items) if (!seen.has(key)) this.drop(key, it);
  }

  /** @param {string} key @param {HudItem} it */
  drop(key, it) {
    it.reticle.remove();
    it.bubble.remove();
    it.line.remove();
    this.items.delete(key);
  }

  clear() {
    for (const [key, it] of this.items) this.drop(key, it);
  }
}
