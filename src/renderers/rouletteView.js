// @ts-check
/**
 * 랜덤 룰렛 슬롯(명세 §5.3) — 릴 여러 개(hotspot: 구역 · 룰, crowd-mix: 구역 · 지표 · 룰)가 1.5초 돌다 추첨 결과에 멈춘다.
 * 추첨 자체는 엔진(rouletteEngine)이 이미 끝냈다. 여기서는 보여 주기만 한다. 릴에 쓰는 말(문구)은 카트리지가 준다.
 */

/**
 * 릴 하나.
 * @typedef {Object} ReelSpec
 * @property {'zone' | 'metric' | 'rule'} kind   모양(class reel-<kind>) — zone은 한 줄, metric·rule은 길면 두 줄
 * @property {string[]} items                    스쳐 지나가는 이름들(앞에서부터)
 * @property {string} final                      멈출 이름
 */

/** 오른쪽 릴일수록 먼저 멈춘다 — 마지막 릴은 전체 시간의 이 비율에 멈춘다 */
const LAST_REEL_RATIO = 0.86;

export class RouletteView {
  /** @param {HTMLElement} host */
  constructor(host) {
    this.host = host;
    this.timer = 0;
  }

  /**
   * @param {{ title: string, reels: ReelSpec[], caption: string, durationMs: number }} o
   *   title: 머리글(예: "SECTOR · RULE 추첨"), caption: 릴이 멈춘 뒤 아래에 보일 한 줄
   * @returns {Promise<void>} 릴이 멈추면
   */
  spin(o) {
    clearTimeout(this.timer);
    this.host.hidden = false;
    this.host.classList.remove('is-landed');
    this.host.innerHTML = `
      <div class="roulette" role="status">
        <p class="roulette-title"><span class="blink-dot"></span> <span class="roulette-title-text"></span></p>
        <div class="reels" data-count="${o.reels.length}">
          ${o.reels.map((r) => `<div class="reel reel-${r.kind}"><div class="reel-strip"></div></div>`).join('')}
        </div>
        <p class="roulette-caption">구역과 룰을 뽑는 중…</p>
      </div>`;
    /** @type {HTMLElement} */ (this.host.querySelector('.roulette-title-text')).textContent = o.title;
    const strips = /** @type {HTMLElement[]} */ ([...this.host.querySelectorAll('.reel-strip')]);
    const caption = /** @type {HTMLElement} */ (this.host.querySelector('.roulette-caption'));
    const lists = o.reels.map((r) => [...r.items, r.final]);
    strips.forEach((strip, i) => fill(strip, lists[i]));

    // 시작 위치를 먼저 그린 뒤(강제 reflow) 끝 위치로 전환한다.
    const itemH = /** @type {HTMLElement} */ (strips[0].firstElementChild).offsetHeight || 56;
    const last = Math.max(1, strips.length - 1);
    strips.forEach((strip, i) => {
      strip.style.transitionDuration = `${Math.round(o.durationMs * (1 - ((1 - LAST_REEL_RATIO) * i) / last))}ms`;
      strip.style.transform = `translateY(${-(lists[i].length - 1) * itemH}px)`;
    });

    return new Promise((resolve) => {
      this.timer = window.setTimeout(() => {
        this.host.classList.add('is-landed');
        caption.textContent = o.caption;
        resolve();
      }, o.durationMs);
    });
  }

  hide() {
    clearTimeout(this.timer);
    this.host.hidden = true;
    this.host.replaceChildren();
  }
}

/** @param {HTMLElement} strip @param {string[]} items */
function fill(strip, items) {
  strip.replaceChildren(
    ...items.map((text) => {
      const el = document.createElement('div');
      el.className = 'reel-item';
      el.textContent = text;
      return el;
    }),
  );
  void strip.offsetHeight;
}
