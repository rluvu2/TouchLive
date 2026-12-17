// @ts-check
/**
 * 멀티터치 락온 엔진 — 명세 §5.4, CLAUDE.md 7장. Chwazi식: 모두가 손가락을 올린 채 버텨야 진행된다(해석 결정 #13).
 * - createSelectionTracker: 포인터 → 플레이어 · 자석 스냅 · 락온 진행률. DOM을 모르고 지도 좌표만 쓴다(해석 결정 #7).
 * - attachPointerInput: 주입받은 요소의 터치(와 PC 디버그용 Shift+클릭)를 같은 포인터 이벤트로 정규화한다.
 *   엔진에서 DOM에 닿는 유일한 곳이다(CLAUDE.md 4장).
 */
import { RULES } from './rules.js';

/** @typedef {import('./types.js').SnapTarget} SnapTarget */
/** @typedef {import('./types.js').PlayerPointer} PlayerPointer */
/** @typedef {import('./types.js').Pick} Pick */
/** @typedef {import('./types.js').TrackerEvent} TrackerEvent */
/** @typedef {{ progress: number, locked: boolean, justLocked: boolean }} TickState */

/**
 * 선택 상태 추적기. 시계는 주입받는다(테스트용).
 * @param {{ now?: () => number, minPlayers?: number, maxPlayers?: number, lockMs?: number }} [opts]
 */
export function createSelectionTracker(opts = {}) {
  const now = opts.now ?? (() => performance.now());
  const minPlayers = opts.minPlayers ?? RULES.MIN_PLAYERS;
  const maxPlayers = opts.maxPlayers ?? RULES.MAX_PLAYERS;
  const lockMs = opts.lockMs ?? RULES.LOCK_HOLD_MS;

  /** @type {SnapTarget[]} */
  let targets = [];
  let hysteresis = 0;
  /** @type {Map<string, PlayerPointer>} */
  const pointers = new Map();
  let stableSince = now();
  let locked = false;
  /** 화면에 알릴 변화 — takeEvents()로 가져간다 @type {TrackerEvent[]} */
  let events = [];
  /** 자리가 없어 빠진 손가락(9번째부터) — 같은 손가락을 두 번 알리지 않는다 */
  const rejected = new Set();

  /** 손가락 추가·이탈·장소 변경 → 락온 게이지 리셋 */
  const changed = () => {
    stableSince = now();
  };

  /** 지금 락온 진행률 — tick()과 같은 계산 */
  const progressNow = () => (pointers.size < minPlayers ? 0 : Math.min(1, (now() - stableSince) / lockMs));

  /** @param {TrackerEvent['type']} type @param {string} key @param {number} slot @param {number} x @param {number} y */
  const emit = (type, key, slot, x, y) => {
    events.push({ type, key, slot, x, y, progress: progressNow() });
  };

  /** @param {string} id */
  const ownerOf = (id) => {
    for (const p of pointers.values()) if (p.targetId === id) return p;
    return null;
  };

  const freeSlot = () => {
    const used = new Set([...pointers.values()].map((p) => p.slot));
    for (let s = 0; s < maxPlayers; s++) if (!used.has(s)) return s;
    return -1;
  };

  /**
   * 다른 포인터가 차지하지 않은 가장 가까운 대상(같은 거리면 id 순).
   * @param {number} x @param {number} y @param {string | null} selfKey
   */
  function nearestFree(x, y, selfKey) {
    /** @type {SnapTarget | null} */
    let best = null;
    let bestD = Infinity;
    for (const t of targets) {
      const owner = ownerOf(t.id);
      if (owner && owner.key !== selfKey) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < bestD || (d === bestD && best !== null && t.id < best.id)) {
        best = t;
        bestD = d;
      }
    }
    return best ? { target: best, d: bestD } : null;
  }

  /**
   * 새 포인터. 9번째부터, 또는 빈 장소가 없으면 무시한다(9번째부터는 'full'로 한 번 알린다).
   * @param {string} key @param {number} x @param {number} y @param {{ pinned?: boolean }} [o]
   * @returns {PlayerPointer | null}
   */
  function down(key, x, y, o = {}) {
    if (locked) return null;
    const existing = pointers.get(key);
    if (existing) {
      move(key, x, y);
      return existing;
    }
    const slot = freeSlot();
    if (slot < 0) {
      if (!rejected.has(key)) {
        rejected.add(key);
        emit('full', key, -1, x, y);
      }
      return null;
    }
    const near = nearestFree(x, y, null);
    if (!near) return null;
    rejected.delete(key);
    /** @type {PlayerPointer} */
    const p = { key, slot, x, y, targetId: near.target.id, pinned: o.pinned ?? false };
    emit('join', key, slot, x, y);
    pointers.set(key, p);
    changed();
    return p;
  }

  /**
   * 포인터 이동. 다른 빈 장소가 히스테리시스만큼 더 가까워질 때만 갈아탄다(경계에서 깜빡이지 않게).
   * @param {string} key @param {number} x @param {number} y
   */
  function move(key, x, y) {
    const p = pointers.get(key);
    if (!p || locked) return;
    p.x = x;
    p.y = y;
    const near = nearestFree(x, y, key);
    if (!near || near.target.id === p.targetId) return;
    const cur = targets.find((t) => t.id === p.targetId);
    const dCur = cur ? Math.hypot(cur.x - x, cur.y - y) : Infinity;
    if (near.d + hysteresis < dCur) {
      emit('switch', key, p.slot, x, y);
      p.targetId = near.target.id;
      changed();
    }
  }

  /** 손가락을 떼면 그 사람은 빠진다(Chwazi식). @param {string} key */
  function up(key) {
    rejected.delete(key);
    if (locked) return;
    const p = pointers.get(key);
    if (!p) return;
    emit('leave', key, p.slot, p.x, p.y);
    pointers.delete(key);
    changed();
  }

  return {
    down,
    move,
    up,

    /**
     * 스냅 대상(마커 표시 위치)을 바꾼다. 화면 크기가 바뀌어도 기존 선택은 유지한다.
     * @param {SnapTarget[]} list @param {{ hysteresis?: number }} [o]
     */
    setTargets(list, o = {}) {
      targets = list.map((t) => ({ id: t.id, x: t.x, y: t.y }));
      hysteresis = o.hysteresis ?? 0;
      const ids = new Set(targets.map((t) => t.id));
      for (const p of [...pointers.values()]) {
        if (ids.has(p.targetId)) continue;
        const near = nearestFree(p.x, p.y, p.key);
        if (near) p.targetId = near.target.id;
        else pointers.delete(p.key);
        changed();
      }
    },

    /**
     * 매 프레임 호출. 2명 이상이 손가락을 올린 채 2.5초 동안 아무 변화가 없으면 락온.
     * @returns {TickState}
     */
    tick() {
      if (locked) return { progress: 1, locked: true, justLocked: false };
      if (pointers.size < minPlayers) return { progress: 0, locked: false, justLocked: false };
      const progress = Math.min(1, (now() - stableSince) / lockMs);
      if (progress < 1) return { progress, locked: false, justLocked: false };
      locked = true;
      return { progress: 1, locked: true, justLocked: true };
    },

    /** 플레이어 목록(색 순서). @returns {PlayerPointer[]} */
    players() {
      return [...pointers.values()].sort((a, b) => a.slot - b.slot).map((p) => ({ ...p }));
    },

    /** @returns {Pick[]} */
    picks() {
      return [...pointers.values()].sort((a, b) => a.slot - b.slot).map((p) => ({ slot: p.slot, nodeId: p.targetId }));
    },

    /**
     * 지난번 이후의 변화(합류 · 이탈 · 장소 변경 · 자리 없음)를 가져가고 비운다. 화면 크기가 바뀌어 다시 맞춘 것은 넣지 않는다.
     * @returns {TrackerEvent[]}
     */
    takeEvents() {
      const out = events;
      events = [];
      return out;
    },

    /** @param {string} key */
    has: (key) => pointers.has(key),
    count: () => pointers.size,
    isLocked: () => locked,

    reset() {
      pointers.clear();
      rejected.clear();
      events = [];
      locked = false;
      changed();
    },
  };
}

/** @typedef {ReturnType<typeof createSelectionTracker>} SelectionTracker */

/**
 * 락온 에스컬레이션 단계 — 0 평소, 1 긴장(LOCK_TENSE_MS 이상 버팀), 2 막판(LOCK_FINAL_MS 이상). 락온했거나 게이지가 멈춰 있으면 0.
 * @param {number} progress 락온 진행률 0~1 @param {boolean} locked
 * @param {{ lockMs?: number, tenseMs?: number, finalMs?: number }} [o]
 * @returns {0 | 1 | 2}
 */
export function lockTension(progress, locked, o = {}) {
  if (locked || !(progress > 0)) return 0;
  const held = progress * (o.lockMs ?? RULES.LOCK_HOLD_MS);
  if (held >= (o.finalMs ?? RULES.LOCK_FINAL_MS)) return 2;
  if (held >= (o.tenseMs ?? RULES.LOCK_TENSE_MS)) return 1;
  return 0;
}

const DRAG_SLOP_PX = 10;
/** 이 요소들 위의 터치는 건드리지 않는다 — 막으면 모바일에서 click이 생기지 않는다(CLAUDE.md 7장). */
const UI_SELECTOR = 'button, a, input, select, textarea, label, [data-ui]';

/**
 * @typedef {Object} InputHandlers
 * @property {(key: string, clientX: number, clientY: number, pinned: boolean) => void} down
 * @property {(key: string, clientX: number, clientY: number) => void} move
 * @property {(key: string) => void} up
 * @property {(clientX: number, clientY: number) => string | null} hitPin   이 위치에 있는 디버그 핀의 키
 */

/**
 * 터치를 포인터 이벤트로 바꾼다. 손가락이 화면에 닿아 있는 동안만 플레이어다(Chwazi식).
 * - 터치: Touch Events(passive:false + preventDefault), identifier로 추적, touchcancel = touchend
 * - PC 디버그(명세의 Shift+클릭, 화면 안내 없음): Pointer Events 중 pointerType 'mouse'만.
 *   Shift+클릭 = 가상 손가락 핀(떼도 남는다), 핀 드래그 = 이동, 핀을 다시 Shift+클릭 = 제거.
 *   터치까지 Pointer Events로 받으면 손가락이 두 번 잡힌다.
 * @param {HTMLElement} el
 * @param {InputHandlers} h
 */
export function attachPointerInput(el, h) {
  /** 화면에 닿아 있는 손가락 @type {Map<number, { x: number, y: number }>} */
  const touches = new Map();
  let pinSeq = 0;
  /** @type {{ key: string, sx: number, sy: number, moved: boolean, created: boolean, id: number } | null} */
  let drag = null;

  /** @param {EventTarget | null} t */
  const isUi = (t) => t instanceof Element && t.closest(UI_SELECTOR) !== null;

  /** @param {TouchEvent} e */
  function onTouchStart(e) {
    if (isUi(e.target)) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      touches.set(t.identifier, { x: t.clientX, y: t.clientY });
      h.down(`t:${t.identifier}`, t.clientX, t.clientY, false);
    }
  }

  /** @param {TouchEvent} e */
  function onTouchMove(e) {
    if (isUi(e.target)) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      touches.set(t.identifier, { x: t.clientX, y: t.clientY });
      h.move(`t:${t.identifier}`, t.clientX, t.clientY);
    }
  }

  /** touchend · touchcancel(OS가 가로챔)을 같게 처리한다. @param {TouchEvent} e */
  function onTouchEnd(e) {
    if (isUi(e.target)) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      touches.delete(t.identifier);
      h.up(`t:${t.identifier}`);
    }
  }

  /** @param {PointerEvent} e */
  function onPointerDown(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !e.shiftKey || isUi(e.target)) return;
    e.preventDefault();
    let key = h.hitPin(e.clientX, e.clientY);
    let created = false;
    if (!key) {
      key = `m:${++pinSeq}`;
      created = true;
      h.down(key, e.clientX, e.clientY, true);
    }
    drag = { key, sx: e.clientX, sy: e.clientY, moved: false, created, id: e.pointerId };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // 캡처를 못 해도 동작은 같다
    }
  }

  /** @param {PointerEvent} e */
  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > DRAG_SLOP_PX) drag.moved = true;
    if (drag.moved) h.move(drag.key, e.clientX, e.clientY);
  }

  /** @param {PointerEvent} e */
  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (e.type !== 'pointercancel' && !d.created && !d.moved) h.up(d.key); // 핀을 다시 Shift+클릭 → 뺀다
  }

  /** 안드로이드 롱프레스 메뉴. @param {Event} e */
  const onContextMenu = (e) => e.preventDefault();

  const active = { passive: false };
  el.addEventListener('touchstart', onTouchStart, active);
  el.addEventListener('touchmove', onTouchMove, active);
  el.addEventListener('touchend', onTouchEnd, active);
  el.addEventListener('touchcancel', onTouchEnd, active);
  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', onPointerUp);
  el.addEventListener('pointercancel', onPointerUp);
  el.addEventListener('contextmenu', onContextMenu);

  return {
    /** 지금 닿아 있는 손가락 — 선택 단계가 열리기 전에 올려 둔 손가락을 등록하는 데 쓴다. */
    activeTouches: () => [...touches.entries()].map(([id, t]) => ({ key: `t:${id}`, x: t.x, y: t.y })),
    detach() {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerUp);
      el.removeEventListener('contextmenu', onContextMenu);
    },
  };
}
