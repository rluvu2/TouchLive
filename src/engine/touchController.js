// @ts-check
/**
 * 멀티터치 락온 엔진 — 명세 §5.4, CLAUDE.md 7장.
 * - createSelectionTracker: 포인터 → 플레이어 · 자석 스냅 · 락온 진행률. DOM을 모르고 지도 좌표만 쓴다(해석 결정 #7).
 * - attachPointerInput: 주입받은 요소의 터치·마우스 입력을 같은 포인터 이벤트로 정규화한다.
 *   엔진에서 DOM에 닿는 유일한 곳이다(CLAUDE.md 4장).
 */
import { RULES } from './rules.js';

/** @typedef {import('./types.js').SnapTarget} SnapTarget */
/** @typedef {import('./types.js').PlayerPointer} PlayerPointer */
/** @typedef {import('./types.js').Pick} Pick */
/** @typedef {'simultaneous' | 'relay'} SelectMode */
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
  /** @type {SelectMode} */
  let mode = 'simultaneous';
  /** @type {Map<string, PlayerPointer>} */
  const pointers = new Map();
  let stableSince = now();
  let locked = false;
  let relaySeq = 0;

  /** 손가락 추가·이탈·장소 변경 → 락온 게이지 리셋 */
  const changed = () => {
    stableSince = now();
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
   * 새 포인터. 9번째부터, 또는 빈 장소가 없으면 무시한다.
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
    if (slot < 0) return null;
    const near = nearestFree(x, y, null);
    if (!near) return null;
    /** @type {PlayerPointer} */
    const p = { key, slot, x, y, targetId: near.target.id, pinned: o.pinned ?? false };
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
      p.targetId = near.target.id;
      changed();
    }
  }

  /** @param {string} key */
  function up(key) {
    if (locked) return;
    if (pointers.delete(key)) changed();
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
      const byId = new Map(targets.map((t) => [t.id, t]));
      for (const p of [...pointers.values()]) {
        const t = byId.get(p.targetId);
        if (!t) {
          const near = nearestFree(p.x, p.y, p.key);
          if (near) p.targetId = near.target.id;
          else pointers.delete(p.key);
          changed();
        } else if (p.key.startsWith('r:')) {
          p.x = t.x; // 릴레이 선택은 마커 위치를 따라간다
          p.y = t.y;
        }
      }
    },

    /** @returns {SelectMode} */
    getMode: () => mode,

    /** 모드를 바꾸면 선택을 모두 지운다. @param {SelectMode} m */
    setMode(m) {
      mode = m;
      pointers.clear();
      locked = false;
      changed();
    },

    /**
     * 릴레이 모드 탭: 찍힌 장소를 다시 누르면 취소, 아니면 다음 사람이 가장 가까운 빈 장소를 찍는다.
     * @param {number} x @param {number} y @param {number} undoRadius 지도 좌표 단위
     * @returns {{ added?: PlayerPointer, removed?: PlayerPointer } | null}
     */
    relayTap(x, y, undoRadius) {
      if (locked || mode !== 'relay') return null;
      /** @type {SnapTarget | null} */
      let nearest = null;
      let nd = Infinity;
      for (const t of targets) {
        const d = Math.hypot(t.x - x, t.y - y);
        if (d < nd) {
          nd = d;
          nearest = t;
        }
      }
      const owner = nearest && nd <= undoRadius ? ownerOf(nearest.id) : null;
      if (owner) {
        pointers.delete(owner.key);
        changed();
        return { removed: owner };
      }
      const slot = freeSlot();
      if (slot < 0) return null;
      const near = nearestFree(x, y, null);
      if (!near) return null;
      /** @type {PlayerPointer} */
      const p = { key: `r:${++relaySeq}`, slot, x: near.target.x, y: near.target.y, targetId: near.target.id, pinned: true };
      pointers.set(p.key, p);
      changed();
      return { added: p };
    },

    /** 릴레이 [결과 확인]. 2명 이상이면 확정한다. */
    confirm() {
      if (locked || pointers.size < minPlayers) return false;
      locked = true;
      return true;
    },

    /**
     * 매 프레임 호출. 동시 터치 모드에서 2명 이상이 2.5초 동안 그대로면 락온.
     * @returns {TickState}
     */
    tick() {
      if (locked) return { progress: 1, locked: true, justLocked: false };
      if (mode !== 'simultaneous' || pointers.size < minPlayers) return { progress: 0, locked: false, justLocked: false };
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

    count: () => pointers.size,
    isLocked: () => locked,

    reset() {
      pointers.clear();
      locked = false;
      relaySeq = 0;
      changed();
    },
  };
}

/** @typedef {ReturnType<typeof createSelectionTracker>} SelectionTracker */

const TAP_SLOP_PX = 10;
/** 이 요소들 위의 터치는 건드리지 않는다 — 막으면 모바일에서 click이 생기지 않는다(CLAUDE.md 7장). */
const UI_SELECTOR = 'button, a, input, select, textarea, label, [data-ui]';

/**
 * @typedef {Object} InputHandlers
 * @property {() => SelectMode} mode
 * @property {(key: string, clientX: number, clientY: number, pinned: boolean) => void} down
 * @property {(key: string, clientX: number, clientY: number) => void} move
 * @property {(key: string) => void} up
 * @property {(clientX: number, clientY: number) => string | null} hitPin   이 위치에 있는 마우스 핀의 키
 * @property {(clientX: number, clientY: number) => void} tap              릴레이 모드의 탭·클릭
 */

/**
 * 터치와 마우스를 같은 포인터 이벤트로 바꾼다.
 * - 터치: Touch Events(passive:false + preventDefault), identifier로 추적, touchcancel = touchend
 * - 마우스: Pointer Events 중 pointerType 'mouse'만(터치까지 받으면 손가락이 두 번 잡힌다).
 *   동시 터치 모드에서 클릭 = 가상 손가락 핀, 핀 드래그 = 이동, 핀 다시 클릭 = 제거(해석 결정 #13).
 * - 릴레이 모드: 탭·클릭 한 번이 한 사람의 선택.
 * @param {HTMLElement} el
 * @param {InputHandlers} h
 */
export function attachPointerInput(el, h) {
  /** 화면에 닿아 있는 손가락 @type {Map<number, { x: number, y: number, sx: number, sy: number }>} */
  const touches = new Map();
  let pinSeq = 0;
  /** @type {{ key: string | null, sx: number, sy: number, moved: boolean, created: boolean, relay: boolean, id: number } | null} */
  let drag = null;

  /** @param {EventTarget | null} t */
  const isUi = (t) => t instanceof Element && t.closest(UI_SELECTOR) !== null;

  /** @param {TouchEvent} e */
  function onTouchStart(e) {
    if (isUi(e.target)) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      touches.set(t.identifier, { x: t.clientX, y: t.clientY, sx: t.clientX, sy: t.clientY });
      if (h.mode() === 'simultaneous') h.down(`t:${t.identifier}`, t.clientX, t.clientY, false);
    }
  }

  /** @param {TouchEvent} e */
  function onTouchMove(e) {
    if (isUi(e.target)) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const s = touches.get(t.identifier);
      if (s) {
        s.x = t.clientX;
        s.y = t.clientY;
      }
      if (h.mode() === 'simultaneous') h.move(`t:${t.identifier}`, t.clientX, t.clientY);
    }
  }

  /** touchend · touchcancel(OS가 가로챔)을 같게 처리한다. @param {TouchEvent} e */
  function onTouchEnd(e) {
    if (isUi(e.target)) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const s = touches.get(t.identifier);
      touches.delete(t.identifier);
      if (h.mode() === 'relay') {
        if (e.type === 'touchend' && s && Math.hypot(t.clientX - s.sx, t.clientY - s.sy) <= TAP_SLOP_PX) h.tap(t.clientX, t.clientY);
      } else {
        h.up(`t:${t.identifier}`);
      }
    }
  }

  /** @param {PointerEvent} e */
  function onPointerDown(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || isUi(e.target)) return;
    e.preventDefault();
    const relay = h.mode() === 'relay';
    let key = null;
    let created = false;
    if (!relay) {
      key = h.hitPin(e.clientX, e.clientY);
      if (!key) {
        key = `m:${++pinSeq}`;
        created = true;
        h.down(key, e.clientX, e.clientY, true);
      }
    }
    drag = { key, sx: e.clientX, sy: e.clientY, moved: false, created, relay, id: e.pointerId };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // 캡처를 못 해도 동작은 같다
    }
  }

  /** @param {PointerEvent} e */
  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > TAP_SLOP_PX) drag.moved = true;
    if (drag.key && drag.moved) h.move(drag.key, e.clientX, e.clientY);
  }

  /** @param {PointerEvent} e */
  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (e.type === 'pointercancel') return;
    if (d.relay) {
      if (!d.moved) h.tap(e.clientX, e.clientY);
    } else if (d.key && !d.created && !d.moved) {
      h.up(d.key); // 핀을 다시 클릭 → 뺀다
    }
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
