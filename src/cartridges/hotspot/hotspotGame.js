// @ts-check
/**
 * 서울 핫플 실시간 인구 내기(hotspot) — 조립 + 상태 머신.
 * 전체 지도(0.8초) → 룰렛(1.5초) → 구역 줌인 → 선택·락온 → 발표.
 * 규칙 판단은 engine/, 그리기는 renderers/, 데이터는 adapters/가 한다. 여기에는 흐름과 게임 문구만 둔다.
 */
import { HUB_URL } from '../../config.js';
import { RULES, WIN_LABELS } from '../../engine/rules.js';
import { activeNodes, buildRound, drawRule, drawSector, frameNodes, sectorMembers } from '../../engine/rouletteEngine.js';
import { rankPicks } from '../../engine/scoringEngine.js';
import { attachPointerInput, createSelectionTracker } from '../../engine/touchController.js';
import { formatCount, formatStamp } from '../../renderers/format.js';
import { TouchHud } from '../../renderers/hud.js';
import { ResultView } from '../../renderers/resultView.js';
import { RouletteView } from '../../renderers/rouletteView.js';
import { SvgMapCropRenderer } from '../../renderers/svgMapCropRenderer.js';

/** @typedef {import('../../engine/types.js').CartridgeData} CartridgeData */
/** @typedef {import('../../engine/types.js').DataMeta} DataMeta */
/** @typedef {import('../../engine/types.js').GeoAsset} GeoAsset */
/** @typedef {import('../../engine/types.js').GameCartridge} GameCartridge */
/** @typedef {import('../../engine/types.js').MapSector} MapSector */
/** @typedef {import('../../engine/types.js').RoundRule} RoundRule */
/** @typedef {import('../../engine/types.js').SpotNode} SpotNode */
/** @typedef {import('../../adapters/dataAdapter.js').DataAdapter} DataAdapter */
/** @typedef {'loading' | 'overview' | 'roulette' | 'zoom' | 'pick' | 'locked' | 'reveal'} Phase */

const DATASET = 'places_live';
const META = 'meta';
const GEO_ASSET = 'seoul_places.geo.json';
const ROULETTE_HOLD_MS = 450; // 릴이 멈춘 뒤 결과를 보여 주는 시간
const LOCK_FLASH_MS = 800;
const SNAP_HYSTERESIS_PX = 14;
const RELAY_UNDO_PX = 30;
const PIN_HIT_PX = 26;
const STALE_MS = 3 * 3600_000; // 이보다 오래된 데이터는 시각을 앰버로
const DECOYS = 10;

/** 룰 문구 — 명세 §5.3의 '역'을 '곳'으로. @param {RoundRule} rule */
export function questionFor(rule) {
  if (rule.winCondition === 'highest') return '지금 실시간 인구가 가장 많은 곳을 찍어라!';
  if (rule.winCondition === 'lowest') return '지금 가장 한산한 꿀통 장소를 찾아라!';
  return `지금 인구가 딱 ${formatCount(rule.targetValue ?? 0)}명에 가장 가까운 곳은?`;
}

const TEMPLATE = `
<div class="game" data-phase="loading" data-mode="simultaneous">
  <div class="map-stage"></div>
  <div class="hud-layer" aria-hidden="true"></div>
  <header class="hud-top" data-ui>
    <a class="icon-btn hud-home" href="${HUB_URL}" aria-label="메인 허브로">🏠</a>
    <div class="telemetry" aria-live="polite">
      <span class="tm-status"><i class="tm-dot"></i><b class="tm-live">LIVE</b></span>
      <span class="tm-time">--:-- 갱신</span>
      <span class="tm-sector">SECTOR: 스캔 중</span>
    </div>
    <button class="mode-toggle" type="button" aria-label="선택 방식 바꾸기">
      <span class="mode-opt" data-mode="simultaneous">👆 동시 터치</span><span class="mode-opt" data-mode="relay">🔄 돌아가며 찍기</span>
    </button>
    <section class="question-banner" hidden>
      <span class="rule-badge"></span>
      <p class="question-text"></p>
      <button class="reroll-btn" type="button">🔄 구역/룰 다시 뽑기</button>
    </section>
  </header>
  <footer class="hud-bottom">
    <p class="hint"></p>
    <div class="relay-bar" data-ui hidden>
      <span class="relay-count">0명 찍음</span>
      <button class="btn btn-primary relay-confirm" type="button" disabled>결과 확인</button>
    </div>
  </footer>
  <div class="overlay roulette-host" data-ui hidden></div>
  <div class="overlay result-host" data-ui hidden></div>
  <div class="lock-flash" hidden><span>LOCKED</span></div>
</div>`;

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {HTMLElement} root
 * @param {{ adapter: DataAdapter, random?: () => number }} ctx
 */
export async function mount(root, ctx) {
  const random = ctx.random ?? Math.random;
  root.innerHTML = TEMPLATE;
  const game = /** @type {HTMLElement} */ (root.querySelector('.game'));
  /** @template {Element} T @param {string} sel @returns {T} */
  const $ = (sel) => /** @type {T} */ (/** @type {unknown} */ (game.querySelector(sel)));

  /** @type {CartridgeData} */
  let data;
  /** @type {GeoAsset} */
  let geo;
  /** @type {DataMeta | null} */
  let meta;
  try {
    [data, geo, meta] = await Promise.all([
      ctx.adapter.loadData(DATASET),
      ctx.adapter.loadAsset(GEO_ASSET),
      ctx.adapter.loadData(META).catch(() => null),
    ]);
  } catch (e) {
    showFatal(game, '실시간 데이터를 불러오지 못했습니다.', e);
    return;
  }
  const nodes = data.nodes;
  if (activeNodes(nodes).length < RULES.SECTOR_MIN_PLACES) {
    showFatal(game, `지금 값이 있는 장소가 ${activeNodes(nodes).length}곳뿐이라 게임을 열 수 없습니다.`, null);
    return;
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const sample = meta?.source === 'sample';

  // ── 화면 요소 ──
  const hudTop = $('.hud-top');
  const hudBottom = $('.hud-bottom');
  const banner = $('.question-banner');
  const ruleBadge = $('.question-banner .rule-badge');
  const questionText = $('.question-text');
  /** @type {HTMLButtonElement} */
  const rerollBtn = $('.reroll-btn');
  const hint = $('.hint');
  const relayBar = $('.relay-bar');
  const relayCount = $('.relay-count');
  /** @type {HTMLButtonElement} */
  const relayConfirm = $('.relay-confirm');
  const lockFlash = $('.lock-flash');
  const tmLive = $('.tm-live');
  const tmTime = $('.tm-time');
  const tmSector = $('.tm-sector');

  game.classList.toggle('is-sample', sample);
  tmLive.textContent = sample ? 'SAMPLE' : 'LIVE';
  tmTime.textContent = `${formatStamp(data.updatedAt)} 갱신`;
  game.classList.toggle('is-stale', Date.now() - Date.parse(data.updatedAt) > STALE_MS);

  /** HUD가 가리는 여백 — 지도는 이 안쪽에 맞춘다. */
  function measureInsets() {
    const W = game.clientWidth;
    const H = game.clientHeight;
    // 좌우는 상단 바의 padding(노치 안전 영역 + 10px)을 따른다 — 가로로 든 아이폰은 노치가 옆에 온다.
    const cs = getComputedStyle(hudTop);
    const ins = {
      top: hudTop.getBoundingClientRect().bottom + 8,
      right: (parseFloat(cs.paddingRight) || 10) + 2,
      bottom: H - hudBottom.getBoundingClientRect().top + 8,
      left: (parseFloat(cs.paddingLeft) || 10) + 2,
    };
    const panel = result.panel();
    if (panel) {
      // 올라오는 애니메이션(transform) 중에도 최종 위치로 재도록 offset 값을 쓴다(오버레이는 화면 원점에 고정).
      if (panel.offsetWidth > W * 0.75) ins.bottom = Math.max(ins.bottom, H - panel.offsetTop + 8);
      else ins.right = Math.max(ins.right, W - panel.offsetLeft + 12);
    }
    return ins;
  }

  const renderer = new SvgMapCropRenderer($('.map-stage'), geo, { insets: measureInsets });
  const hud = new TouchHud($('.hud-layer'));
  const roulette = new RouletteView($('.roulette-host'));
  const result = new ResultView($('.result-host'), {
    onNext: () => void startRound({}),
    onRetry: () => round && void startRound({ sector: round.sector, rerolls: 0 }),
    homeHref: HUB_URL,
  });
  const tracker = createSelectionTracker();

  /** @type {Phase} */
  let phase = 'loading';
  /** @type {{ sector: MapSector, members: SpotNode[], rule: RoundRule, cartridge: GameCartridge } | null} */
  let round = null;
  let rerollsLeft = 0;
  let gen = 0;
  let raf = 0;
  let lastHint = '';
  const finePointer = typeof matchMedia === 'function' && matchMedia('(any-pointer: fine)').matches;

  /** @param {Phase} p */
  function setPhase(p) {
    phase = p;
    game.dataset.phase = p;
  }

  // ── 입력 ──
  const input = attachPointerInput(game, {
    mode: () => tracker.getMode(),
    down(key, cx, cy, pinned) {
      if (phase !== 'pick') return;
      const m = renderer.clientToMap(cx, cy);
      tracker.down(key, m.x, m.y, { pinned });
    },
    move(key, cx, cy) {
      if (phase !== 'pick') return;
      const m = renderer.clientToMap(cx, cy);
      // 선택 단계가 열리기 전에 올려 둔 손가락은 움직이는 순간 등록한다.
      if (key.startsWith('t:') && !tracker.players().some((p) => p.key === key)) tracker.down(key, m.x, m.y);
      else tracker.move(key, m.x, m.y);
    },
    up(key) {
      if (phase === 'pick') tracker.up(key);
    },
    hitPin(cx, cy) {
      for (const p of tracker.players()) {
        if (!p.key.startsWith('m:')) continue;
        const c = renderer.mapToClient(p.x, p.y);
        if (Math.hypot(c.x - cx, c.y - cy) <= PIN_HIT_PX) return p.key;
      }
      return null;
    },
    tap(cx, cy) {
      if (phase !== 'pick') return;
      const m = renderer.clientToMap(cx, cy);
      tracker.relayTap(m.x, m.y, renderer.pxToMap(RELAY_UNDO_PX));
    },
  });

  renderer.onRelayout = () => {
    if (phase === 'pick') tracker.setTargets(renderer.getTargets(), { hysteresis: renderer.pxToMap(SNAP_HYSTERESIS_PX) });
  };

  // ── 버튼 ──
  rerollBtn.addEventListener('click', () => {
    if (phase !== 'pick' || rerollsLeft <= 0) return;
    void startRound({ rerolls: rerollsLeft - 1 });
  });
  $('.mode-toggle').addEventListener('click', () => {
    tracker.setMode(tracker.getMode() === 'simultaneous' ? 'relay' : 'simultaneous');
    hud.clear();
    renderer.setOccupancy(new Map());
    syncModeUi();
    renderer.relayout();
  });
  relayConfirm.addEventListener('click', () => {
    if (phase === 'pick' && tracker.confirm()) void onLocked();
  });

  function syncModeUi() {
    const relay = tracker.getMode() === 'relay';
    game.dataset.mode = tracker.getMode();
    relayBar.hidden = !relay || phase !== 'pick';
    lastHint = '';
  }

  // ── 라운드 흐름 ──
  /** @param {{ sector?: MapSector, rerolls?: number }} o */
  async function startRound(o) {
    const my = ++gen;
    stopLoop();
    rerollsLeft = o.rerolls ?? RULES.REROLLS_PER_ROUND;
    const sector = o.sector ?? drawSector(nodes, { random });
    const members = sectorMembers(sector, nodes);
    const rule = drawRule(members, { random });
    round = { sector, members, rule, cartridge: buildRound(data, sector, rule, questionFor) };

    setPhase('overview');
    tracker.reset();
    hud.clear();
    result.hide();
    roulette.hide();
    renderer.clearReveal();
    banner.hidden = true;
    relayBar.hidden = true;
    lockFlash.hidden = true;
    tmSector.textContent = 'SECTOR: 서울 전역 스캔';
    setHint('서울 주요 121곳 실시간 관측 중…');
    renderer.showOverview();
    await sleep(RULES.OVERVIEW_MS);
    if (my !== gen) return;

    setPhase('roulette');
    setHint('구역과 룰을 뽑는 중…');
    await roulette.spin({
      zone: sector.sectorName,
      count: members.length,
      rule: WIN_LABELS[rule.winCondition],
      decoys: decoyZones(sector),
      durationMs: RULES.ROULETTE_MS,
    });
    if (my !== gen) return;
    await sleep(ROULETTE_HOLD_MS);
    if (my !== gen) return;
    roulette.hide();

    ruleBadge.textContent = WIN_LABELS[rule.winCondition];
    questionText.textContent = round.cartridge.question;
    rerollBtn.hidden = rerollsLeft <= 0;
    banner.hidden = false;
    tmSector.textContent = `SECTOR: ${sector.sectorName} (${members.length}곳)`;
    setPhase('zoom');
    setHint('');
    await renderer.zoomToSector(sector, members);
    if (my !== gen) return;

    tracker.setTargets(renderer.getTargets(), { hysteresis: renderer.pxToMap(SNAP_HYSTERESIS_PX) });
    setPhase('pick');
    syncModeUi();
    if (tracker.getMode() === 'simultaneous') {
      for (const t of input.activeTouches()) {
        const m = renderer.clientToMap(t.x, t.y);
        tracker.down(t.key, m.x, m.y);
      }
    }
    renderer.relayout(); // 릴레이 막대가 생겼을 수 있다
    startLoop();
  }

  /** 슬롯에서 스쳐 지나갈 가짜 구역 이름 @param {MapSector} sector */
  function decoyZones(sector) {
    const pool = nodes.filter((n) => n.id !== sector.stationIds[0]);
    return Array.from({ length: DECOYS }, () => {
      const n = pool[Math.floor(random() * pool.length)];
      return `${n.label} 일대 · ${RULES.SECTOR_MIN_PLACES + Math.floor(random() * (RULES.SECTOR_MAX_PLACES - RULES.SECTOR_MIN_PLACES + 1))}곳`;
    });
  }

  function startLoop() {
    stopLoop();
    const step = () => {
      if (phase !== 'pick') return;
      const t = tracker.tick();
      drawHud(t.progress, t.locked);
      if (t.justLocked) {
        void onLocked();
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  function stopLoop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  /** @param {number} progress @param {boolean} locked */
  function drawHud(progress, locked) {
    const players = tracker.players();
    renderer.setOccupancy(new Map(players.map((p) => [p.targetId, p.slot])));
    hud.render(
      players.map((p) => {
        const c = renderer.mapToClient(p.x, p.y);
        const m = renderer.markerClientPos(p.targetId);
        return { key: p.key, slot: p.slot, x: c.x, y: c.y, tx: m?.x ?? null, ty: m?.y ?? null, label: byId.get(p.targetId)?.label ?? '' };
      }),
      progress,
      locked,
      { top: hudTop.getBoundingClientRect().bottom + 4, bottom: hudBottom.getBoundingClientRect().top - 4 },
    );
    const n = players.length;
    const relay = tracker.getMode() === 'relay';
    relayCount.textContent = `${n}명 찍음`;
    relayConfirm.disabled = n < RULES.MIN_PLAYERS;
    if (relay) {
      setHint(n === 0 ? '한 명씩 차례로 장소를 탭하세요 · 다시 탭하면 취소' : n < RULES.MIN_PLAYERS ? '한 명 더 찍어야 승부할 수 있어요' : '다 찍었으면 [결과 확인]');
    } else if (n === 0) {
      setHint(finePointer ? '각자 손가락을 올리세요 · PC는 클릭으로 손가락 핀을 놓아요 (핀을 다시 클릭하면 빠짐)' : '각자 장소에 손가락을 올리고 2.5초 버티세요 (2~8명)');
    } else if (n < RULES.MIN_PLAYERS) {
      setHint('한 명 더! 2명 이상 올려야 시작돼요');
    } else {
      setHint(locked ? 'LOCKED' : `LOCKING ${Math.round(progress * 100)}% · 손을 떼지 마세요`);
    }
  }

  /** 안내 문구 — 비어 있어도 자리는 남긴다(높이가 바뀌면 지도 배치가 문구 밑으로 깔린다). @param {string} text */
  function setHint(text) {
    if (text === lastHint) return;
    lastHint = text;
    hint.textContent = text || ' ';
    hint.style.visibility = text ? 'visible' : 'hidden';
  }

  async function onLocked() {
    const my = gen;
    stopLoop();
    setPhase('locked');
    drawHud(1, true);
    // 진동은 보너스다 — 시각 피드백이 기본(CLAUDE.md 7장). iOS Safari에는 vibrate가 없고,
    // 크롬은 페이지에서 한 번이라도 탭(손을 뗌)한 뒤에만 허용한다(손가락을 올린 채 맞는 첫 락온은 진동 없음).
    const activation = /** @type {{ hasBeenActive?: boolean } | undefined} */ (/** @type {any} */ (navigator).userActivation);
    if (typeof navigator.vibrate === 'function' && (activation?.hasBeenActive ?? true)) {
      try {
        navigator.vibrate([70, 40, 140]);
      } catch {
        // 무시
      }
    }
    lockFlash.hidden = false;
    relayBar.hidden = true;
    await sleep(LOCK_FLASH_MS);
    if (my !== gen) return;
    lockFlash.hidden = true;
    reveal();
  }

  function reveal() {
    if (!round) return;
    const r = round;
    const ranked = rankPicks({ winCondition: r.rule.winCondition, targetValue: r.rule.targetValue, picks: tracker.picks(), nodes: r.members });
    hud.clear();
    banner.hidden = true; // 결과 패널 제목이 같은 내용을 보여 준다 — 지도 공간을 넓힌다
    setPhase('reveal');
    setHint('');
    renderer.reveal(ranked, frameNodes(ranked.map((e) => e.node)));
    const done = result.show({ ranked, winCondition: r.rule.winCondition, targetValue: r.rule.targetValue, sample, updatedAt: data.updatedAt });
    renderer.relayout(); // 결과 패널을 피해, 찍은 장소들에 맞춰 지도를 다시 맞춘다
    void done.then(() => {
      if (phase === 'reveal') renderer.revealValues();
    });
  }

  await startRound({});
}

/**
 * @param {HTMLElement} game @param {string} message @param {unknown} error
 */
function showFatal(game, message, error) {
  if (error) console.error(error);
  game.dataset.phase = 'error';
  game.innerHTML = `
    <div class="fatal" data-ui>
      <p class="fatal-title">⚠ 관제 데이터 수신 실패</p>
      <p class="fatal-msg"></p>
      <div class="fatal-actions">
        <button class="btn btn-primary" type="button" data-act="retry">다시 시도</button>
        <a class="btn btn-ghost" href="${HUB_URL}">🏠 메인 허브</a>
      </div>
    </div>`;
  /** @type {HTMLElement} */ (game.querySelector('.fatal-msg')).textContent = message;
  game.querySelector('[data-act="retry"]')?.addEventListener('click', () => location.reload());
}
