// @ts-check
/**
 * 가로 무대 — 플레이 화면은 늘 가로로 보인다(해석 결정 #15).
 * 폰을 테이블 가운데 눕혀 두고 둘러앉아 보므로, 브라우저가 세로(회전 잠금 등)여도
 * 무대를 시계 방향으로 90° 돌려 가로로 그린다. 브라우저가 이미 가로면 돌리지 않는다.
 *
 * 무대 안의 위치는 모두 '무대 좌표'(가로 기준 px, 왼쪽 위 원점)다.
 * - 터치·마우스의 clientX/Y는 toLocal()로 바꿔 쓴다.
 * - getBoundingClientRect는 돌아간 상자를 돌려주므로 무대 안 배치 계산에는 쓰지 않는다(offset* · clientWidth를 쓴다).
 * - CSS 미디어 쿼리는 돌리기 전의 브라우저 크기를 보므로, 크기별 스타일은 무대 클래스(is-short)로 건다.
 */

const SHORT_PX = 500; // 무대 높이가 이 이하면 HUD를 촘촘하게(.is-short)

export class LandscapeStage {
  /** @param {HTMLElement} el @param {{ win?: Window }} [opts] */
  constructor(el, opts = {}) {
    this.el = el;
    this.win = opts.win ?? window;
    this.rotated = false;
    this.viewportW = 0;
    this.width = 0;
    this.height = 0;
    this.apply = this.apply.bind(this);
    this.win.addEventListener('resize', this.apply);
    this.win.addEventListener('orientationchange', this.apply);
    this.apply();
  }

  apply() {
    const W = this.win.innerWidth;
    const H = this.win.innerHeight;
    this.rotated = H > W;
    this.viewportW = W;
    this.width = this.rotated ? H : W;
    this.height = this.rotated ? W : H;
    const s = this.el.style;
    s.width = `${this.width}px`;
    s.height = `${this.height}px`;
    // 무대 (u, v) → 화면 (W − v, u): 시계 방향 90° 회전 후 오른쪽으로 W만큼
    s.transform = this.rotated ? `translateX(${W}px) rotate(90deg)` : '';
    this.el.classList.toggle('is-rotated', this.rotated);
    this.el.classList.toggle('is-short', this.height <= SHORT_PX);
  }

  /** 화면(client) 좌표 → 무대 좌표 @param {number} clientX @param {number} clientY */
  toLocal(clientX, clientY) {
    return this.rotated ? { x: clientY, y: this.viewportW - clientX } : { x: clientX, y: clientY };
  }

  destroy() {
    this.win.removeEventListener('resize', this.apply);
    this.win.removeEventListener('orientationchange', this.apply);
  }
}
