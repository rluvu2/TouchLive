// @ts-check
/**
 * svg_map_crop 렌더러(해석 결정 #4) — 121곳 영역 폴리곤으로 서울 지도를 그리고 추첨 구역으로 확대한다.
 * - 영역이 없는 노드(gas-sniper의 주유소)는 점으로 그리고, 121곳 영역은 배경으로만 남긴다.
 * - 무대 좌표(가로 무대 기준 px, landscapeStage.js) ↔ 지도 좌표 변환을 함수로 넘겨준다. 엔진은 지도 좌표만 안다(CLAUDE.md 4장).
 *   무대가 90° 돌아가 있을 수 있으므로 getBoundingClientRect를 쓰지 않는다.
 * - 글씨는 테이블 가운데 놓인 폰을 둘러앉아 보는 크기다(해석 결정 #17) — 마커 상자도 그 크기로 잡는다.
 * - 붙어 있는 장소는 마커를 벌려 그리고 실제 위치와 지시선으로 잇는다. 스냅 대상은 이 표시 위치다(해석 결정 #12).
 * - 게임 규칙은 판단하지 않는다. 값(metricValue)은 reveal() 이후에만 그린다.
 */
import { formatValue } from './format.js';

/** @typedef {import('../engine/types.js').GeoAsset} GeoAsset */
/** @typedef {import('../engine/types.js').SpotNode} SpotNode */
/** @typedef {import('../engine/types.js').MapSector} MapSector */
/** @typedef {import('../engine/types.js').SnapTarget} SnapTarget */
/** @typedef {import('../engine/types.js').RankedEntry} RankedEntry */
/** @typedef {{ top: number, right: number, bottom: number, left: number }} Insets */
/** 화면 전체에 해당하는 viewBox(지도 좌표) + 배율 s(px/m) @typedef {{ x: number, y: number, w: number, h: number, s: number }} View */
/** @typedef {{ id: string, x0: number, y0: number, x: number, y: number, el: HTMLElement | null }} MarkerSlot */

const SVG_NS = 'http://www.w3.org/2000/svg';
const ZOOM_MS = 900;
/** 마커가 차지하는 상자(px) — 이보다 가까우면 벌린다. top = 기준점(고리 중심) 위로 차지하는 높이 */
// CSS의 마커 크기(control-room.css '마커')와 맞춘다.
const MARKER_BOX = Object.freeze({ w: 128, h: 74, top: 16 }); // 선택 중: 고리 30px + 이름 15px 두 줄까지
const MARKER_BOX_REVEAL = Object.freeze({ w: 156, h: 106, top: 48 }); // 발표: 위에 값 태그까지
const MARKER_BOX_COMPACT = Object.freeze({ w: 66, h: 66, top: 48 }); // 발표(5명 이상): 고리 + 순위만
const MARKER_BOX_DENSE = Object.freeze({ w: 108, h: 62, top: 13 }); // 선택 중인데 자리가 모자랄 때: 한 단계 작은 마커(이름 14px)
const REVEAL_FULL_MAX = 4; // 이보다 많이 찍으면 지도 마커는 순위만 보인다(이름·값은 결과 카드에)
const EDGE_PAD_PX = 6;
const INSET_GAP_PX = 6; // 게임이 HUD 경계에서 띄워 준 여백(measureInsets의 +6)
const LEADER_MIN_PX = 6;
const GRID_STEP_M = 1000;

/**
 * @param {string} tag @param {Record<string, string | number>} [attrs]
 * @returns {SVGElement}
 */
function svgEl(tag, attrs = {}) {
  const el = /** @type {SVGElement} */ (document.createElementNS(SVG_NS, tag));
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** @param {number} t */
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class SvgMapCropRenderer {
  /**
   * @param {HTMLElement} root 지도 영역(화면 전체)
   * @param {GeoAsset} geo
   * @param {{ insets?: () => Insets, points?: SpotNode[] }} [opts]
   *   insets: HUD가 가리는 화면 여백(px)
   *   points: 고를 수 있는 노드 — 지오 자산에 영역이 없는 것(예: 주유소)은 점으로 그린다. 영역이 있으면 영역 대표점이 이미 있다
   */
  constructor(root, geo, opts = {}) {
    this.root = root;
    this.geo = geo;
    this.insets = opts.insets ?? (() => ({ top: 0, right: 0, bottom: 0, left: 0 }));
    /** @type {View} */
    this.view = { ...geo.bounds, s: 1 };
    /** @type {MapSector['viewBox']} */
    this.box = geo.bounds;
    /** @type {SpotNode[]} */
    this.members = [];
    /** @type {Map<string, MarkerSlot>} */
    this.layout = new Map();
    /** @type {Map<string, SVGElement>} */
    this.areaEls = new Map();
    /** @type {Map<string, SVGElement>} */
    this.dotEls = new Map();
    this.anim = 0;
    this.animating = false;
    this.occupancyKey = '';
    /** 발표 중 남겨 둘 마커 @type {Set<string> | null} */
    this.focusIds = null;
    /** 화면 배치가 바뀌면(크기 변경 등) 호출된다 @type {(() => void) | null} */
    this.onRelayout = null;

    root.classList.add('map-root');
    root.dataset.mode = 'overview';
    this.svg = svgEl('svg', { class: 'map-svg', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    this.gridLayer = svgEl('g', { class: 'map-grid' });
    this.areaLayer = svgEl('g', { class: 'map-areas' });
    this.dotLayer = svgEl('g', { class: 'map-dots' });
    this.svg.append(this.gridLayer, this.areaLayer, this.dotLayer);
    this.sweep = document.createElement('div');
    this.sweep.className = 'radar-sweep';
    this.leaders = svgEl('svg', { class: 'map-leaders', 'aria-hidden': 'true' });
    this.markerLayer = document.createElement('div');
    this.markerLayer.className = 'map-markers';
    root.append(this.svg, this.sweep, this.leaders, this.markerLayer);

    this.drawGrid();
    this.drawAreas();
    this.drawPoints(opts.points ?? []);
    this.resizeObserver = new ResizeObserver(() => this.relayout());
    this.resizeObserver.observe(root);
  }

  drawGrid() {
    const { w, h } = this.geo.bounds;
    let d = '';
    for (let x = 0; x <= w; x += GRID_STEP_M) d += `M${x} 0V${h}`;
    for (let y = 0; y <= h; y += GRID_STEP_M) d += `M0 ${y}H${w}`;
    this.gridLayer.append(svgEl('path', { d }));
  }

  drawAreas() {
    // 영역이 겹치므로 큰 영역을 아래에, 작은 영역을 위에 그린다(CLAUDE.md 8장).
    const places = [...this.geo.places].sort((a, b) => b.areaKm2 - a.areaKm2);
    for (const p of places) {
      const area = svgEl('path', { d: p.d, class: 'area' });
      this.areaLayer.append(area);
      this.areaEls.set(p.id, area);
      const dot = svgEl('path', { d: `M${p.x} ${p.y}h0`, class: 'area-dot' });
      this.dotLayer.append(dot);
      this.dotEls.set(p.id, dot);
    }
  }

  /**
   * 영역이 없는 노드(예: 주유소)를 점으로 그린다. 그런 노드가 있으면 장소 대표점은 숨기고(has-points) 영역은 배경으로만 남긴다.
   * @param {SpotNode[]} nodes
   */
  drawPoints(nodes) {
    const extra = nodes.filter((n) => !this.areaEls.has(n.id) && Number.isFinite(n.svgX) && Number.isFinite(n.svgY));
    if (!extra.length) return;
    this.root.classList.add('has-points');
    for (const n of extra) {
      const dot = svgEl('path', { d: `M${n.svgX} ${n.svgY}h0`, class: 'area-dot point-dot' });
      this.dotLayer.append(dot);
      this.dotEls.set(n.id, dot);
    }
  }

  /**
   * 지도 상자를 HUD 여백을 뺀 화면 영역에 맞추는 전체 화면 viewBox.
   * @param {MapSector['viewBox']} box @returns {View}
   */
  fit(box) {
    const W = this.root.clientWidth || 1;
    const H = this.root.clientHeight || 1;
    const ins = this.insets();
    const sw = Math.max(60, W - ins.left - ins.right);
    const sh = Math.max(60, H - ins.top - ins.bottom);
    const s = Math.min(sw / box.w, sh / box.h);
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    return { x: cx - (ins.left + sw / 2) / s, y: cy - (ins.top + sh / 2) / s, w: W / s, h: H / s, s };
  }

  /** @param {View} v */
  apply(v) {
    this.view = v;
    this.svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
  }

  /** 지도 좌표 → 무대 좌표(px). 지도 영역은 무대 왼쪽 위에 붙어 있다. @param {number} x @param {number} y */
  mapToLocal(x, y) {
    return { x: (x - this.view.x) * this.view.s, y: (y - this.view.y) * this.view.s };
  }

  /** 무대 좌표(px) → 지도 좌표. @param {number} u @param {number} v */
  localToMap(u, v) {
    return { x: this.view.x + u / this.view.s, y: this.view.y + v / this.view.s };
  }

  /** HUD를 뺀 지도 영역의 가로/세로 — 구역 추첨이 이 비율로 상자를 잡는다. */
  safeAspect() {
    const ins = this.insets();
    const w = Math.max(1, this.root.clientWidth - ins.left - ins.right);
    const h = Math.max(1, this.root.clientHeight - ins.top - ins.bottom);
    return w / h;
  }

  /**
   * 지금 화면에 겹치지 않게 놓을 수 있는 최대 마커 수.
   * 보통 마커 기준(dense = false)은 구역 장소 수의 상한으로 — 글씨를 줄이지 않도록,
   * 작은 마커 기준(dense = true)은 줌할 때 더 확대할지 정하는 데 쓴다.
   * @param {boolean} [dense]
   */
  markerCapacity(dense = false) {
    const b = dense ? MARKER_BOX_DENSE : MARKER_BOX;
    const r = this.markerRange(b);
    return (Math.floor((r.maxX - r.minX) / b.w) + 1) * (Math.floor((r.maxY - r.minY) / b.h) + 1);
  }

  /** 마커 기준점(고리 중심)을 놓을 수 있는 범위. @param {{ w: number, h: number, top: number }} b */
  markerRange(b) {
    const W = this.root.clientWidth;
    const H = this.root.clientHeight;
    const ins = this.insets();
    const minX = ins.left + b.w / 2 + EDGE_PAD_PX;
    const minY = ins.top + b.top + EDGE_PAD_PX;
    return {
      minX,
      maxX: Math.max(minX, W - ins.right - b.w / 2 - EDGE_PAD_PX),
      minY,
      maxY: Math.max(minY, H - ins.bottom - (b.h - b.top) - EDGE_PAD_PX),
    };
  }

  /** 화면 px 길이 → 지도 좌표 길이. @param {number} px */
  pxToMap(px) {
    return px / this.view.s;
  }

  /** 서울 전체 지도(0.8초 연출의 첫 화면). */
  showOverview() {
    this.stopAnim();
    this.focusIds = null;
    this.members = [];
    this.layout.clear();
    this.renderMarkers();
    this.setMembership(null);
    this.root.dataset.mode = 'overview';
    this.root.classList.remove('show-values', 'is-compact');
    this.box = this.geo.bounds;
    this.apply(this.fit(this.box));
  }

  /**
   * 줌인할 화면을 확정한다 — 확대한 지도 영역(HUD 밖)에 보이는 장소는 모두 멤버(선택 가능)다(해석 결정 #11).
   * 마커를 겹치지 않게 놓을 수 없을 만큼 많이 보이면 구역 중심을 기준으로 조금씩 더 확대한다(minCount 아래로는 줄이지 않는다).
   * 추첨 때와 지금의 HUD 높이(질문 줄 수 등)가 달라도 '보이는 것 = 고를 수 있는 것'이 지켜진다.
   * @param {MapSector['viewBox']} box @param {SpotNode[]} candidates @param {number} minCount
   */
  planView(box, candidates, minCount) {
    const W = this.root.clientWidth;
    const H = this.root.clientHeight;
    const ins = this.insets();
    const capacity = this.markerCapacity(true);
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    /** @type {{ box: MapSector['viewBox'], members: SpotNode[] } | null} */
    let best = null;
    let b = box;
    for (let i = 0; i < 16; i++) {
      const v = this.fit(b);
      // 여백(INSET_GAP_PX)까지 넓혀 HUD 경계에 걸친 장소도 멤버로 — 마커는 안쪽으로 당겨 그린다
      const x0 = v.x + (ins.left - INSET_GAP_PX) / v.s;
      const x1 = v.x + (W - ins.right + INSET_GAP_PX) / v.s;
      const y0 = v.y + (ins.top - INSET_GAP_PX) / v.s;
      const y1 = v.y + (H - ins.bottom + INSET_GAP_PX) / v.s;
      const inside = candidates
        .filter((n) => n.svgX >= x0 && n.svgX <= x1 && n.svgY >= y0 && n.svgY <= y1)
        .sort((p, q) => Math.hypot(p.svgX - cx, p.svgY - cy) - Math.hypot(q.svgX - cx, q.svgY - cy) || (p.id < q.id ? -1 : 1));
      if (best && inside.length < minCount) break; // 더 확대하면 너무 적다 — 직전 화면을 쓴다
      best = { box: b, members: inside };
      if (inside.length <= capacity) break;
      b = { x: cx - (b.w * 0.92) / 2, y: cy - (b.h * 0.92) / 2, w: b.w * 0.92, h: b.h * 0.92 };
    }
    return /** @type {{ box: MapSector['viewBox'], members: SpotNode[] }} */ (best);
  }

  /**
   * 추첨 구역으로 줌인하고 멤버 마커를 그린다.
   * @param {MapSector} sector @param {SpotNode[]} candidates 고를 수 있는 장소 전체(활성 장소)
   * @param {{ minCount?: number }} [o]
   * @returns {Promise<SpotNode[]>} 확정된 멤버 — 확대한 화면에 보이는 장소 전부
   */
  zoomToSector(sector, candidates, o = {}) {
    this.stopAnim();
    this.focusIds = null;
    const plan = this.planView(sector.viewBox, candidates, o.minCount ?? 1);
    this.members = plan.members;
    this.box = plan.box;
    this.layout.clear();
    this.renderMarkers();
    this.setMembership(new Set(plan.members.map((n) => n.id)));
    this.root.dataset.mode = 'sector';
    this.root.classList.remove('show-values', 'is-compact');
    const from = this.view;
    const to = this.fit(this.box);
    const ms = reducedMotion() ? 0 : ZOOM_MS;
    this.animating = true;
    return new Promise((resolve) => {
      const t0 = performance.now();
      /** @param {number} now */
      const step = (now) => {
        const k = ms ? Math.min(1, (now - t0) / ms) : 1;
        const e = easeInOutCubic(k);
        // 폭은 지수 보간(줌이 일정한 속도로 느껴지게), 중심은 선형 보간
        const w = from.w * (to.w / from.w) ** e;
        const h = w * (from.h / from.w);
        const cx = from.x + from.w / 2 + (to.x + to.w / 2 - (from.x + from.w / 2)) * e;
        const cy = from.y + from.h / 2 + (to.y + to.h / 2 - (from.y + from.h / 2)) * e;
        this.apply({ x: cx - w / 2, y: cy - h / 2, w, h, s: to.s * (to.w / w) });
        if (k < 1) {
          this.anim = requestAnimationFrame(step);
          return;
        }
        this.animating = false;
        this.apply(to);
        this.layoutMarkers();
        resolve(plan.members);
      };
      this.anim = requestAnimationFrame(step);
    });
  }

  stopAnim() {
    cancelAnimationFrame(this.anim);
    this.anim = 0;
    this.animating = false;
  }

  /** 화면 크기나 HUD 여백이 바뀌었을 때 다시 맞춘다. */
  relayout() {
    if (this.animating) return;
    this.apply(this.fit(this.box));
    if (this.members.length) this.layoutMarkers();
    this.onRelayout?.();
  }

  /** @param {Set<string> | null} ids */
  setMembership(ids) {
    for (const [id, el] of this.areaEls) {
      el.classList.toggle('is-member', ids?.has(id) ?? false);
      el.classList.toggle('is-outside', ids ? !ids.has(id) : false);
      el.classList.remove('is-taken');
    }
    for (const [id, el] of this.dotEls) el.classList.toggle('is-member', ids?.has(id) ?? false);
    this.occupancyKey = '';
  }

  /** 멤버 마커를 화면에 배치한다 — 상자끼리 겹치지 않게 벌린다(결정론적). */
  layoutMarkers() {
    const W = this.root.clientWidth;
    const H = this.root.clientHeight;
    // 발표 중에는 결과 패널이 화면을 가리므로 찍힌 장소만 남은 공간에 배치한다.
    const focus = this.focusIds;
    const list = focus ? this.members.filter((n) => focus.has(n.id)) : this.members;
    /** @param {{ w: number, h: number, top: number }} b */
    const capacity = (b) => {
      const r = this.markerRange(b);
      return (Math.floor((r.maxX - r.minX) / b.w) + 1) * (Math.floor((r.maxY - r.minY) / b.h) + 1);
    };
    let box = !focus ? MARKER_BOX : focus.size > REVEAL_FULL_MAX ? MARKER_BOX_COMPACT : MARKER_BOX_REVEAL;
    const dense = !focus && capacity(box) < list.length; // 칸이 모자라면 한 단계 작은 마커로
    if (dense) box = MARKER_BOX_DENSE;
    this.root.classList.toggle('is-dense', dense);
    const { minX, maxX, minY, maxY } = this.markerRange(box);
    /** @param {number} v */
    const cx = (v) => Math.min(maxX, Math.max(minX, v));
    /** @param {number} v */
    const cy = (v) => Math.min(maxY, Math.max(minY, v));
    const pts = list.map((n) => {
      const p = this.mapToLocal(n.svgX, n.svgY);
      return { id: n.id, x0: p.x, y0: p.y, x: cx(p.x), y: cy(p.y), el: /** @type {HTMLElement | null} */ (null) };
    });
    relaxBoxes(pts, box, cx, cy);
    resolveLeftovers(pts, box, cx, cy, Math.max(W, H));
    if (hasOverlap(pts, box)) gridAssign(pts, box, minX, maxX, minY, maxY); // 공간이 빠듯하면 칸에 맞춰 넣는다
    const prev = this.layout;
    this.layout = new Map(pts.map((p) => [p.id, { ...p, el: prev.get(p.id)?.el ?? null }]));
    this.renderMarkers();
  }

  renderMarkers() {
    const W = this.root.clientWidth;
    const H = this.root.clientHeight;
    const byId = new Map(this.members.map((n) => [n.id, n]));
    const keep = new Set(this.layout.keys());
    for (const el of [...this.markerLayer.children]) {
      if (!(el instanceof HTMLElement) || !keep.has(el.dataset.id ?? '')) el.remove();
    }
    for (const slot of this.layout.values()) {
      if (!slot.el) {
        const el = document.createElement('div');
        el.className = 'marker';
        el.dataset.id = slot.id;
        const ring = document.createElement('span');
        ring.className = 'marker-ring';
        const label = document.createElement('span');
        label.className = 'marker-label';
        label.textContent = byId.get(slot.id)?.label ?? slot.id;
        const tag = document.createElement('span');
        tag.className = 'marker-tag';
        el.append(ring, label, tag);
        this.markerLayer.append(el);
        slot.el = el;
      }
      slot.el.style.transform = `translate(${slot.x.toFixed(1)}px, ${slot.y.toFixed(1)}px)`;
    }
    // 실제 위치 ↔ 마커 지시선
    this.leaders.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const parts = [];
    for (const s of this.layout.values()) {
      if (Math.hypot(s.x - s.x0, s.y - s.y0) < LEADER_MIN_PX) continue;
      parts.push(`<line x1="${s.x0.toFixed(1)}" y1="${s.y0.toFixed(1)}" x2="${s.x.toFixed(1)}" y2="${s.y.toFixed(1)}"/>`);
      parts.push(`<circle cx="${s.x0.toFixed(1)}" cy="${s.y0.toFixed(1)}" r="2.5"/>`);
    }
    this.leaders.innerHTML = parts.join('');
  }

  /** 스냅 대상 = 마커 표시 위치(지도 좌표). @returns {SnapTarget[]} */
  getTargets() {
    return [...this.layout.values()].map((s) => ({ id: s.id, x: this.view.x + s.x / this.view.s, y: this.view.y + s.y / this.view.s }));
  }

  /** 마커 표시 위치(무대 좌표). @param {string} id */
  markerLocalPos(id) {
    const s = this.layout.get(id);
    return s ? { x: s.x, y: s.y } : null;
  }

  /**
   * 누가 어느 장소를 찜했는지 칠한다(바뀐 경우에만 DOM을 고친다).
   * @param {Map<string, number>} slotsById 장소 id → 플레이어 슬롯
   */
  setOccupancy(slotsById) {
    const key = [...slotsById].map(([id, s]) => `${id}:${s}`).sort().join(',');
    if (key === this.occupancyKey) return;
    this.occupancyKey = key;
    for (const s of this.layout.values()) {
      const slot = slotsById.get(s.id);
      const taken = slot !== undefined;
      for (const el of [s.el, this.areaEls.get(s.id)]) {
        if (!el) continue;
        el.classList.toggle('is-taken', taken);
        if (taken) el.style.setProperty('--c', `var(--player-${slot + 1})`);
        else el.style.removeProperty('--c');
      }
    }
  }

  /**
   * 발표: 지도를 어둡게 하고 찍은 장소만 비춘다. 값 태그는 revealValues() 때 보인다.
   * 다음 relayout()부터 지도는 focusBox(찍은 장소를 감싸는 상자)에 맞춘다.
   * @param {RankedEntry[]} ranked @param {MapSector['viewBox']} [focusBox]
   */
  reveal(ranked, focusBox) {
    this.root.dataset.mode = 'reveal';
    this.root.classList.remove('show-values');
    this.focusIds = new Set(ranked.map((e) => e.node.id));
    const compact = ranked.length > REVEAL_FULL_MAX;
    this.root.classList.toggle('is-compact', compact);
    if (focusBox) this.box = focusBox;
    for (const e of ranked) {
      const s = this.layout.get(e.node.id);
      if (!s?.el) continue;
      s.el.classList.add('is-picked');
      s.el.classList.toggle('is-loser', e.isLast);
      s.el.style.setProperty('--c', `var(--player-${e.slot + 1})`);
      const tag = s.el.querySelector('.marker-tag');
      const rank = e.isLast ? '꼴찌' : `${e.rank}위`;
      if (tag) tag.textContent = compact ? rank : `${rank} · ${formatValue(e.node.metricValue, e.node.metricUnit)}`;
    }
  }

  revealValues() {
    this.root.classList.add('show-values');
  }

  clearReveal() {
    this.focusIds = null;
    this.root.classList.remove('show-values', 'is-compact');
    for (const s of this.layout.values()) {
      s.el?.classList.remove('is-picked', 'is-loser');
      const tag = s.el?.querySelector('.marker-tag');
      if (tag) tag.textContent = '';
    }
    if (this.root.dataset.mode === 'reveal') this.root.dataset.mode = 'sector';
  }

  destroy() {
    this.stopAnim();
    this.resizeObserver.disconnect();
    this.root.replaceChildren();
  }
}

/**
 * @param {{ x: number, y: number }[]} pts @param {{ w: number, h: number }} box
 */
function hasOverlap(pts, box) {
  for (let a = 0; a < pts.length; a++) {
    for (let b = a + 1; b < pts.length; b++) {
      if (Math.abs(pts[a].x - pts[b].x) < box.w - 1 && Math.abs(pts[a].y - pts[b].y) < box.h - 1) return true;
    }
  }
  return false;
}

/**
 * 마지막 수단 — 배치 영역을 마커 상자 크기의 칸으로 나누고, 각 마커를 지금 위치에서 가장 가까운 빈칸에 넣는다
 * (거리가 짧은 짝부터 정한다). 칸이 마커보다 적으면 손대지 않는다. 결정론적이다.
 * @param {{ x: number, y: number }[]} pts @param {{ w: number, h: number }} box
 * @param {number} minX @param {number} maxX @param {number} minY @param {number} maxY
 */
function gridAssign(pts, box, minX, maxX, minY, maxY) {
  const cols = Math.max(1, Math.floor((maxX - minX) / box.w) + 1);
  const rows = Math.max(1, Math.floor((maxY - minY) / box.h) + 1);
  if (cols * rows < pts.length) return;
  const sx = cols > 1 ? (maxX - minX) / (cols - 1) : 0;
  const sy = rows > 1 ? (maxY - minY) / (rows - 1) : 0;
  /** @type {{ x: number, y: number }[]} */
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({ x: cols > 1 ? minX + c * sx : (minX + maxX) / 2, y: rows > 1 ? minY + r * sy : (minY + maxY) / 2 });
    }
  }
  /** @type {{ i: number, j: number, d: number }[]} */
  const pairs = [];
  pts.forEach((p, i) => cells.forEach((cell, j) => pairs.push({ i, j, d: Math.hypot(cell.x - p.x, cell.y - p.y) })));
  pairs.sort((a, b) => a.d - b.d || a.i - b.i || a.j - b.j);
  const usedP = new Set();
  const usedC = new Set();
  for (const { i, j } of pairs) {
    if (usedP.has(i) || usedC.has(j)) continue;
    usedP.add(i);
    usedC.add(j);
    pts[i].x = cells[j].x;
    pts[i].y = cells[j].y;
    if (usedP.size === pts.length) break;
  }
}

/**
 * 밀어내기로도 남은 겹침 정리 — 앞에서부터 차례로 놓고, 이미 놓인 상자와 겹치면
 * 지금 위치에서 나선형으로 넓혀 가며 가장 가까운 빈자리로 옮긴다. 빈자리가 없으면 그대로 둔다. 결정론적이다.
 * @param {{ x: number, y: number }[]} pts
 * @param {{ w: number, h: number }} box
 * @param {(v: number) => number} clampX @param {(v: number) => number} clampY
 * @param {number} maxRadius
 */
function resolveLeftovers(pts, box, clampX, clampY, maxRadius) {
  /** @type {{ x: number, y: number }[]} */
  const placed = [];
  /** @param {number} x @param {number} y */
  const free = (x, y) => placed.every((q) => Math.abs(q.x - x) >= box.w - 1 || Math.abs(q.y - y) >= box.h - 1);
  for (const p of pts) {
    if (!free(p.x, p.y)) {
      search: for (let r = 4; r <= maxRadius; r += 4) {
        const steps = Math.max(8, Math.round((2 * Math.PI * r) / 6));
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * 2 * Math.PI;
          const x = clampX(p.x + r * Math.cos(a));
          const y = clampY(p.y + r * Math.sin(a));
          if (free(x, y)) {
            p.x = x;
            p.y = y;
            break search;
          }
        }
      }
    }
    placed.push(p);
  }
}

/**
 * 마커 상자 겹침 풀기 — 덜 겹친 축으로 반씩 밀고, 원래 위치로 약하게 당긴다. 난수 없이 결정론적이다.
 * @param {{ x0: number, y0: number, x: number, y: number }[]} pts
 * @param {{ w: number, h: number }} box
 * @param {(v: number) => number} clampX @param {(v: number) => number} clampY
 */
function relaxBoxes(pts, box, clampX, clampY) {
  const n = pts.length;
  for (let it = 0; it < 400; it++) {
    let overlap = false;
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const A = pts[a];
        const B = pts[b];
        const dx = B.x - A.x;
        const dy = B.y - A.y;
        const ox = box.w - Math.abs(dx);
        const oy = box.h - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        overlap = true;
        const dirX = dx > 0 || (dx === 0 && (A.x0 < B.x0 || (A.x0 === B.x0 && a < b))) ? 1 : -1;
        const dirY = dy > 0 || (dy === 0 && (A.y0 < B.y0 || (A.y0 === B.y0 && a < b))) ? 1 : -1;
        const pushX = () => {
          const m = ox / 2 + 0.25;
          const ax = clampX(A.x - dirX * m);
          const bx = clampX(B.x + dirX * m);
          const moved = Math.abs(ax - A.x) + Math.abs(bx - B.x);
          A.x = ax;
          B.x = bx;
          return moved;
        };
        const pushY = () => {
          const m = oy / 2 + 0.25;
          const ay = clampY(A.y - dirY * m);
          const by = clampY(B.y + dirY * m);
          const moved = Math.abs(ay - A.y) + Math.abs(by - B.y);
          A.y = ay;
          B.y = by;
          return moved;
        };
        // 덜 겹친 축으로 민다. 그 축이 화면 끝에 막혀 거의 못 움직이면(가로 화면의 낮은 지도) 다른 축으로 비킨다.
        if (ox / box.w <= oy / box.h) {
          if (pushX() < ox * 0.25) pushY();
        } else if (pushY() < oy * 0.25) {
          pushX();
        }
      }
    }
    const spring = it < 200 ? 0.04 : 0;
    for (const p of pts) {
      p.x = clampX(p.x + (p.x0 - p.x) * spring);
      p.y = clampY(p.y + (p.y0 - p.y) * spring);
    }
    if (!overlap && spring === 0) break;
  }
}
