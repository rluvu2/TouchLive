// @ts-check
/**
 * 터치 HUD — 회전하는 십자 조준선 + 레이더 파동 + 락온 게이지 + 말풍선(명세 §3, §5.4) + 게이지가 끊긴 이유 잔상(QA 지침 1.2).
 * 결과 발표 때는 손가락 자리의 말풍선이 그대로 값(LED 카운트업)과 순위로 바뀐다(해석 결정 #25).
 * 엔진이 낸 상태를 그리기만 한다(해석 결정 #7). 좌표는 모두 무대 좌표(px)다.
 */
import { RULES } from '../engine/rules.js';
import { formatMetric } from './format.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const BUBBLE_MARGIN_PX = 8;
const CROWDED_PLAYERS = 5; // 이 이상이면 조준선을 작게 그린다
const COUNT_UP_MS = 1000; // 안전권 값이 0부터 올라가는 시간(LED 카운트업, 명세 §5.6) — 끝나면 바로 순위가 찍힌다
const PHOTO_COUNT_MS = 1600; // 꼴찌 후보(포토 피니시)는 안전권이 멈춘 뒤 0.6초 더, 끝에서 크게 감속한다(QA 지침 1.1 · 2.2)
/** 게이지가 처음부터인 이유를 그 자리에 남기는 시간(QA 지침 1.2 · 2.2) */
const FLASH_MS = Object.freeze({ leave: 1000, join: 800, switch: 700, full: 1400 });
const FLASH_MARK = Object.freeze({ leave: '✕', join: '⚡', switch: '↔', full: '✋' });

/** @param {number} t */
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
/** @param {number} t */
const easeOutQuint = (t) => 1 - (1 - t) ** 5;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 결과 발표 — 이 플레이어의 말풍선이 순위와 값으로 바뀐다.
 * @typedef {Object} HudResult
 * @property {string} rank         "2위" · "공동 2위" · "꼴찌"
 * @property {string} note         "면제" · "당첨" · ''
 * @property {number} value        판정 값(metricValue) — 0부터 올라간다
 * @property {string} unit         "명" · "%" · "원"
 * @property {boolean} isFirst
 * @property {boolean} isLast
 * @property {boolean} [photo]    꼴찌 후보 — 값이 늦게, 끝에서 감속하며 올라가고 순위도 마지막에 찍힌다(포토 피니시)
 */

/**
 * @typedef {Object} HudPlayer
 * @property {string} key
 * @property {number} slot
 * @property {number} x            포인터 위치
 * @property {number} y
 * @property {number | null} tx    스냅된 마커 위치
 * @property {number | null} ty
 * @property {string} label        스냅된 장소 이름
 * @property {HudResult} [result]  결과 발표 — 있으면 말풍선이 "<장소> 찜" 대신 장소 이름과 순위 · 값을 보인다
 */

/**
 * @typedef {Object} HudItem
 * @property {HTMLElement} reticle
 * @property {SVGCircleElement} gauge
 * @property {HTMLElement} tag
 * @property {HTMLElement} bubble
 * @property {HTMLElement} text
 * @property {SVGLineElement} line
 * @property {string} content      지금 말풍선 내용 — 바뀔 때만 다시 그리고 크기를 잰다
 * @property {number} bw
 * @property {number} bh
 * @property {{ el: HTMLElement, to: number, unit: string, photo: boolean } | null} led  결과 값(카운트업)
 */

/**
 * 말풍선 자리 — 손가락 바로 위(60px)가 먼저고, 이미 놓은 말풍선과 겹치면 가까운 자리부터 위아래 · 옆으로 비켜 본다.
 * 빈자리가 없으면 가장 덜 겹치는 자리에 둔다. 같은 입력이면 늘 같은 자리다.
 * @param {{ x: number, y: number }} p 손가락 위치 @param {number} bw @param {number} bh 말풍선 크기
 * @param {{ x: number, y: number, w: number, h: number }[]} placed 이미 놓은 말풍선
 * @param {number} W 화면 폭 @param {number} minTop @param {number} maxBottom 놓을 수 있는 세로 범위
 * @returns {{ x: number, y: number }}
 */
function placeBubble(p, bw, bh, placed, W, minTop, maxBottom) {
  const step = bh + 4;
  const above = p.y - RULES.BUBBLE_OFFSET_PX - bh / 2;
  const below = p.y + RULES.BUBBLE_OFFSET_PX - bh / 2;
  const ys = [above, above - step, below, above - 2 * step, below + step].filter((y) => y >= minTop && y + bh <= maxBottom);
  if (!ys.length) ys.push(Math.min(Math.max(minTop, above), maxBottom - bh));
  const shift = bw / 2 + 4;
  const spots = [0, -shift, shift, -2 * shift, 2 * shift]
    .flatMap((dx) => ys.map((y) => ({ x: Math.min(Math.max(p.x - bw / 2 + dx, BUBBLE_MARGIN_PX), W - bw - BUBBLE_MARGIN_PX), y, cost: Math.abs(dx) + Math.abs(y - above) })))
    .sort((a, b) => a.cost - b.cost); // 안정 정렬 — 같은 거리면 위 목록 순서(가운데 → 왼쪽 → 오른쪽)
  /** @param {{ x: number, y: number }} s */
  const overlap = (s) =>
    placed.reduce((sum, q) => sum + Math.max(0, Math.min(s.x + bw, q.x + q.w) - Math.max(s.x, q.x)) * Math.max(0, Math.min(s.y + bh, q.y + q.h) - Math.max(s.y, q.y)), 0);
  let best = spots[0];
  let least = Infinity;
  for (const s of spots) {
    const o = overlap(s);
    if (o < least) {
      best = s;
      least = o;
      if (o === 0) break;
    }
  }
  return { x: best.x, y: best.y };
}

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
    /** 결과 값 카운트업이 시작된 뒤 지난 시간(ms) — 다 올라갔으면 Infinity */
    this.elapsed = 0;
    this.countRaf = 0;
    /** 카운트업이 끝나기를 기다리는 쪽 — clear()로 멈춰도 풀어 준다 @type {(() => void) | null} */
    this.countDone = null;
    /** 떠 있는 변화 잔상 @type {Set<HTMLElement>} */
    this.flashes = new Set();
  }

  /**
   * 락온 게이지가 처음부터인 이유를 그 자리에 잠깐 남긴다 — ✕ 뗀 손가락(마지막 자리) · ⚡ 합류 · ↔ 장소 변경 · ✋ 9번째 손가락(8명까지).
   * 무엇을 그릴지는 게임이 정한다(해석 결정 #7). 저절로 사라진다.
   * @param {'leave' | 'join' | 'switch' | 'full'} kind @param {number} x @param {number} y 무대 좌표 @param {number} slot 0~7, 9번째 손가락은 -1(회색)
   */
  flash(kind, x, y, slot) {
    const el = document.createElement('div');
    el.className = `hud-flash is-${kind}`;
    if (slot >= 0) el.style.setProperty('--c', `var(--player-${slot + 1})`);
    el.style.setProperty('--dur', `${FLASH_MS[kind]}ms`);
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    const label = kind === 'full' ? `${RULES.MAX_PLAYERS}명까지` : `P${slot + 1} ${{ leave: '이탈', join: '합류', switch: '변경' }[kind]}`;
    el.innerHTML = `<span class="hud-flash-ring"></span><b class="hud-flash-mark">${FLASH_MARK[kind]}</b><span class="hud-flash-label">${label}</span>`;
    this.layer.append(el);
    this.flashes.add(el);
    setTimeout(() => {
      el.remove();
      this.flashes.delete(el);
    }, FLASH_MS[kind]);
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
      content: '',
      bw: 0,
      bh: 0,
      led: null,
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
    this.layer.classList.toggle('is-result', players.some((p) => p.result));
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

      // 말풍선: 터치점 위 60px, 화면 밖이면 안쪽으로(명세 §5.4). 발표 때는 같은 자리에서 순위 · 값으로 바뀐다(해석 결정 #25)
      const r = p.result;
      const content = r ? `${p.label}|${r.rank}|${r.note}|${r.value}|${r.unit}` : `${p.label} 찜`;
      if (it.content !== content) {
        it.content = content;
        if (r) {
          this.fillResult(it, p.label, r);
        } else {
          it.text.textContent = content;
          it.led = null;
          it.bubble.classList.remove('is-result', 'is-first', 'is-last');
        }
        it.bw = it.bubble.offsetWidth;
        it.bh = it.bubble.offsetHeight;
        this.paintLed(it); // 크기는 최종 값으로 쟀다 — 카운트업 중에도 말풍선 폭이 그대로다
      }
      const spot = placeBubble(p, it.bw, it.bh, placed, W, minTop, maxBottom);
      placed.push({ ...spot, w: it.bw, h: it.bh });
      it.bubble.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px)`;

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

  /**
   * 말풍선을 결과로 바꾼다 — 윗줄 장소 이름, 아랫줄 [순위(면제·당첨) 값 단위]. 순위는 showRanks() 때 찍힌다.
   * 이름을 남기는 것은 붙어 있는 장소끼리 말풍선이 서로의 마커 이름을 가려도 무엇을 골랐는지 보이게 하려는 것이다.
   * 값 칸은 최종 값의 자릿수만큼 폭을 잡아 둔다(고정폭 숫자) — 카운트업 중에 말풍선이 흔들리지 않게.
   * @param {HudItem} it @param {string} label 고른 장소 이름 @param {HudResult} r
   */
  fillResult(it, label, r) {
    const place = document.createElement('span');
    place.className = 'bubble-place';
    place.textContent = label;
    const rank = document.createElement('span');
    rank.className = 'bubble-rank';
    rank.textContent = r.rank;
    if (r.note) {
      const note = document.createElement('small');
      note.textContent = r.note;
      rank.append(note);
    }
    const final = formatMetric(r.value, r.unit);
    const led = document.createElement('b');
    led.className = 'led';
    led.textContent = final;
    led.style.minWidth = `${final.length}ch`;
    const unit = document.createElement('small');
    unit.textContent = r.unit;
    const value = document.createElement('span');
    value.className = 'bubble-value';
    value.append(led, unit);
    const line = document.createElement('span');
    line.className = 'bubble-line';
    line.append(rank, value);
    it.text.replaceChildren(place, line);
    it.bubble.classList.add('is-result');
    it.bubble.classList.toggle('is-first', r.isFirst);
    it.bubble.classList.toggle('is-last', r.isLast);
    it.led = { el: led, to: r.value, unit: r.unit, photo: r.photo === true };
  }

  /**
   * 값 칠하기 — 안전권은 COUNT_UP_MS 동안, 꼴찌 후보는 PHOTO_COUNT_MS 동안 끝에서 크게 감속하며 올라간다.
   * 다 올라간 말풍선에는 순위를 찍는다(is-ranked) — 안전권이 먼저 확정되고 꼴찌 후보만 남는다(포토 피니시).
   * @param {HudItem} it
   */
  paintLed(it) {
    if (!it.led) return;
    const photo = it.led.photo;
    const t = Math.min(1, this.elapsed / (photo ? PHOTO_COUNT_MS : COUNT_UP_MS));
    it.led.el.textContent = formatMetric(it.led.to * (photo ? easeOutQuint(t) : easeOutCubic(t)), it.led.unit);
    it.bubble.classList.toggle('is-ranked', t >= 1);
    it.bubble.classList.toggle('is-photo', photo && t < 1 && this.elapsed > 0);
  }

  /**
   * 결과 값을 0부터 올린다(LED 카운트업, 명세 §5.6). 안전권이 먼저 끝나 순위가 찍히고, 꼴찌 후보는 늦게 결착한다.
   * @returns {Promise<void>} 다 올라가면 — clear()로 멈춰도 끝난다
   */
  countUp() {
    this.stopCount();
    const reduced = reducedMotion();
    const total = [...this.items.values()].some((it) => it.led?.photo) ? PHOTO_COUNT_MS : COUNT_UP_MS;
    return new Promise((resolve) => {
      this.countDone = resolve;
      const t0 = performance.now();
      /** @param {number} now */
      const step = (now) => {
        this.elapsed = reduced ? Infinity : now - t0;
        for (const it of this.items.values()) this.paintLed(it);
        if (this.elapsed < total) {
          this.countRaf = requestAnimationFrame(step);
          return;
        }
        this.elapsed = Infinity;
        this.stopCount();
      };
      this.countRaf = requestAnimationFrame(step);
    });
  }

  /** 카운트업을 멈추고 기다리는 쪽을 풀어 준다. */
  stopCount() {
    cancelAnimationFrame(this.countRaf);
    this.countRaf = 0;
    const done = this.countDone;
    this.countDone = null;
    done?.();
  }

  /**
   * 락온 에스컬레이션(QA 지침 2.2) — 1 긴장: 조준선이 빨라지고 화면 가장자리가 앰버로 숨 쉰다, 2 막판: 더 밝게 조인다.
   * 단계는 게임이 정한다(touchController lockTension). @param {0 | 1 | 2} level
   */
  setTension(level) {
    this.layer.classList.toggle('is-tense', level >= 1);
    this.layer.classList.toggle('is-final', level >= 2);
  }

  /**
   * 무한 리셋 완화(QA 지침 1.3) — 게이지가 자꾸 끊기면 양옆 가장자리에 스캔 라인이 돈다. 켜고 끄는 때는 게임이 정한다.
   * @param {boolean} on
   */
  setCoach(on) {
    this.layer.classList.toggle('is-coach', on);
  }

  /** 순위를 찍는다(카운트업이 끝난 뒤) — 꼴찌 말풍선은 빨갛게 흔들린다. */
  showRanks() {
    this.layer.classList.add('show-ranks');
  }

  /** @param {string} key @param {HudItem} it */
  drop(key, it) {
    it.reticle.remove();
    it.bubble.remove();
    it.line.remove();
    this.items.delete(key);
  }

  clear() {
    this.stopCount();
    this.elapsed = 0;
    for (const [key, it] of this.items) this.drop(key, it);
    for (const el of this.flashes) el.remove();
    this.flashes.clear();
    this.layer.classList.remove('is-result', 'show-ranks', 'is-tense', 'is-final', 'is-coach');
  }
}
