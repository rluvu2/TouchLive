// @ts-check
/**
 * 더블 랜덤 룰렛 슬롯(명세 §5.3) — 구역 릴과 룰 릴이 1.5초 돌다 추첨 결과에 멈춘다.
 * 추첨 자체는 엔진(rouletteEngine)이 이미 끝냈다. 여기서는 보여 주기만 한다. 룰 이름(문구)은 카트리지가 준다.
 */

export class RouletteView {
  /** @param {HTMLElement} host */
  constructor(host) {
    this.host = host;
    this.timer = 0;
  }

  /**
   * @param {{ zone: string, count?: number, rule: string, rules: readonly string[], decoys: string[], durationMs: number }} o
   *   count를 주면 구역 이름 뒤에 "· N곳"을 붙인다(장소 수는 줌할 때 확정되므로 보통 생략한다).
   *   rules는 룰 릴에 스쳐 지나가는 이름들이고, 릴은 rule에 멈춘다.
   * @returns {Promise<void>} 릴이 멈추면
   */
  spin(o) {
    clearTimeout(this.timer);
    this.host.hidden = false;
    this.host.classList.remove('is-landed');
    this.host.innerHTML = `
      <div class="roulette" role="status">
        <p class="roulette-title"><span class="blink-dot"></span> SECTOR · RULE 추첨</p>
        <div class="reels">
          <div class="reel reel-zone"><div class="reel-strip"></div></div>
          <div class="reel reel-rule"><div class="reel-strip"></div></div>
        </div>
        <p class="roulette-caption">구역과 룰을 뽑는 중…</p>
      </div>`;
    const [zoneStrip, ruleStrip] = /** @type {HTMLElement[]} */ ([...this.host.querySelectorAll('.reel-strip')]);
    const caption = /** @type {HTMLElement} */ (this.host.querySelector('.roulette-caption'));
    const finalZone = o.count === undefined ? o.zone : `${o.zone} · ${o.count}곳`;
    const zoneItems = [...o.decoys, finalZone];
    const ruleItems = [...Array.from({ length: 12 }, (_, i) => o.rules[i % o.rules.length]), o.rule];
    fill(zoneStrip, zoneItems);
    fill(ruleStrip, ruleItems);

    // 시작 위치를 먼저 그린 뒤(강제 reflow) 끝 위치로 전환한다.
    const itemH = /** @type {HTMLElement} */ (zoneStrip.firstElementChild).offsetHeight || 56;
    zoneStrip.style.transitionDuration = `${o.durationMs}ms`;
    ruleStrip.style.transitionDuration = `${Math.round(o.durationMs * 0.86)}ms`;
    zoneStrip.style.transform = `translateY(${-(zoneItems.length - 1) * itemH}px)`;
    ruleStrip.style.transform = `translateY(${-(ruleItems.length - 1) * itemH}px)`;

    return new Promise((resolve) => {
      this.timer = window.setTimeout(() => {
        this.host.classList.add('is-landed');
        caption.textContent = `${finalZone} · ${o.rule}`;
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
