// @ts-check
/**
 * 지도 찍기 게임의 공용 진행(조립 + 상태 머신) — hotspot · crowd-mix · gas-sniper가 함께 쓴다(해석 결정 #23 · #24).
 * 전체 지도(0.8초) → 룰렛(1.5초) → 구역 줌인 → 선택·락온 → 발표.
 * 발표는 지도를 움직이지 않고 손가락 자리 그대로 값과 순위를 보이며, 순위표(오른쪽 패널)는 누를 때만 연다(해석 결정 #25).
 * 게임마다 다른 것(데이터 · 고를 수 있는 장소 · 룰 뽑기 · 판정 값 · 문구)은 MapPickSpec으로 받는다.
 * 규칙 판단은 engine/, 그리기는 renderers/, 데이터는 adapters/가 한다. 여기에는 흐름만 둔다.
 * 화면은 늘 가로 무대(landscapeStage.js) 위에 그린다 — 무대 안 좌표는 모두 무대 좌표다(해석 결정 #15).
 * 측정(해석 결정 #26)은 ctx.track으로만 보낸다(없으면 보내지 않는다). 흐름 · 화면 · 문구를 바꾸지 않고, 이벤트 이름 · 매개변수는
 * docs/ANALYTICS.md 카탈로그 그대로다.
 */
import { HUB_URL } from '../config.js';
import { DATA_STALE_MS, RULES } from '../engine/rules.js';
import { activeNodes, buildRound, drawSector, sectorMembers, zoneName as defaultZoneName } from '../engine/rouletteEngine.js';
import { photoFinishSlots, rankPicks } from '../engine/scoringEngine.js';
import { attachPointerInput, createSelectionTracker, lockTension } from '../engine/touchController.js';
import { formatStamp, isStale, rankLabels, splitQuestion } from '../renderers/format.js';
import { TouchHud } from '../renderers/hud.js';
import { LandscapeStage } from '../renderers/landscapeStage.js';
import { ResultView } from '../renderers/resultView.js';
import { RouletteView } from '../renderers/rouletteView.js';
import { SvgMapCropRenderer } from '../renderers/svgMapCropRenderer.js';

/** @typedef {import('../engine/types.js').CartridgeData} CartridgeData */
/** @typedef {import('../engine/types.js').DataMeta} DataMeta */
/** @typedef {import('../engine/types.js').GeoAsset} GeoAsset */
/** @typedef {import('../engine/types.js').GameCartridge} GameCartridge */
/** @typedef {import('../engine/types.js').MapSector} MapSector */
/** @typedef {import('../engine/types.js').PlayerPointer} PlayerPointer */
/** @typedef {import('../engine/types.js').RankedEntry} RankedEntry */
/** @typedef {import('../engine/types.js').RoundRule} RoundRule */
/** @typedef {import('../engine/types.js').SpotNode} SpotNode */
/** @typedef {import('../engine/types.js').TrackerEvent} TrackerEvent */
/** @typedef {import('../adapters/dataAdapter.js').DataAdapter} DataAdapter */
/** @typedef {import('../renderers/hud.js').HudPlayer} HudPlayer */
/** @typedef {import('../renderers/hud.js').HudResult} HudResult */
/** @typedef {import('../renderers/resultView.js').ResultCopy} ResultCopy */
/** @typedef {import('../renderers/rouletteView.js').ReelSpec} ReelSpec */
/** @typedef {import('../engine/types.js').TrackFn} TrackFn */
/** @typedef {'loading' | 'overview' | 'roulette' | 'zoom' | 'pick' | 'locked' | 'reveal' | 'error'} Phase */
/** 판을 시작한 까닭 — round_reason @typedef {'first' | 'next' | 'reroll' | 'retry'} RoundReason */

/**
 * 게임마다 다른 것. 지도는 모두 지오 자산(121곳 영역)을 쓰고, 데이터는 기본 places_live.json(121곳)이다.
 * @typedef {Object} MapPickSpec
 * @property {string} id                                   카트리지 id — 라운드 GameCartridge에 쓴다
 * @property {string} title
 * @property {string} [dataset]                             실시간 데이터 이름(기본 places_live) — public/data/<이름>.json
 * @property {string} [metaDataset]                         SAMPLE 표시에 쓰는 메타(기본 meta)
 * @property {string} [scanText]                            전체 지도에서 룰렛을 뽑는 동안의 질문 자리 문구(기본 "서울 주요 121곳 실시간 관측 중…")
 * @property {number} [staleMs]                             이보다 오래된 데이터는 LIVE 대신 '지연'(앰버)으로(기본 DATA_STALE_MS.places — 3시간)
 * @property {(center: SpotNode) => string} [zoneName]      구역 이름 — 중심 장소로 짓는다(기본 "<이름> 일대")
 * @property {(data: CartridgeData) => SpotNode[]} [places] 고를 수 있는 장소(기본: data.nodes). 빠진 장소는 지도에 영역만 보인다
 * @property {(members: SpotNode[], random: () => number) => RoundRule} drawRule  구역 멤버를 보고 이번 판 룰을 뽑는다
 * @property {(nodes: SpotNode[], rule: RoundRule) => SpotNode[]} [score]        이 룰로 판정할 값(metricValue · metricUnit · tieBreakerValue)을 채운 노드(기본: 그대로)
 * @property {(rule: RoundRule) => string} question        상단 질문 — "실시간 인구가 가장 많은 곳"
 * @property {string} rouletteTitle                         룰렛 머리글 — "SECTOR · RULE 추첨"
 * @property {(rule: RoundRule) => ReelSpec[]} reels        구역 릴 뒤에 오는 릴들
 * @property {(rule: RoundRule) => string} caption          릴이 멈춘 뒤 구역 이름 뒤에 붙는 말
 * @property {(rule: RoundRule) => ResultCopy} result       결과 화면 문구
 */

const DATASET = 'places_live';
const META = 'meta';
const GEO_ASSET = 'seoul_places.geo.json';
const SCAN_TEXT = '서울 주요 121곳 실시간 관측 중…';
const ROULETTE_HOLD_MS = 450; // 릴이 멈춘 뒤 결과를 보여 주는 시간
const LOCK_FLASH_MS = 800;
const RESET_NOTICE_PROGRESS = 0.2; // 이만큼 찬 게이지를 끊은 합류 · 장소 변경만 알린다(0.5초 — 처음 손가락을 올리는 동안은 조용히)
const RESET_NOTICE_MS = 1600; // 안내 줄에 이유를 보이는 시간
const TENSION_BUZZ_MS = Object.freeze({ tense: 18, final: 32 }); // 락온 에스컬레이션 진동 — 락온 진동([70, 40, 140])보다 짧게
/** 룰 방향 기호 — 거꾸로 앉은 사람에게는 색이 먼저 읽힌다(색은 control-room.css --rule-*, QA 지침 1.2 · 2.1) */
const RULE_MARK = Object.freeze({ highest: '▲', lowest: '▼', target_closest: '◎' });
const SNAP_HYSTERESIS_PX = 16;
const PIN_HIT_PX = 30;
const DECOYS = 10;
const REEL_SPINS = 12; // 릴에서 스쳐 지나가는 이름 수

/**
 * 릴에 스쳐 지나갈 이름 — 후보를 차례로 되풀이한다.
 * @param {readonly string[]} pool @param {number} [n]
 */
export const cycle = (pool, n = REEL_SPINS) => Array.from({ length: n }, (_, i) => pool[i % pool.length]);

const TEMPLATE = `
<div class="game" data-phase="loading">
  <div class="map-stage"></div>
  <div class="hud-layer" aria-hidden="true"></div>
  <header class="hud-top">
    <a class="icon-btn hud-home" href="${HUB_URL}" aria-label="메인 허브로">🏠</a>
    <section class="question-banner">
      <b class="rule-chip" aria-hidden="true" hidden></b>
      <p class="question-text"></p>
      <button class="reroll-btn" type="button" hidden>🔄 구역/룰 다시 뽑기</button>
    </section>
    <button class="icon-btn fullscreen-btn" type="button" aria-label="전체 화면" hidden>⛶</button>
  </header>
  <footer class="hud-bottom">
    <div class="telemetry" aria-live="polite">
      <span class="tm-status"><i class="tm-dot"></i><b class="tm-live">LIVE</b></span>
      <span class="tm-time">--:-- 갱신</span>
      <span class="tm-sector">SECTOR: 스캔 중</span>
    </div>
    <p class="hint"></p>
    <div class="reveal-actions" data-ui hidden>
      <button class="btn" type="button" data-act="ranks">📋 순위표</button>
      <button class="btn btn-primary" type="button" data-act="next">🎲 다음 판</button>
    </div>
  </footer>
  <div class="overlay roulette-host" data-ui hidden></div>
  <div class="overlay result-host" data-ui hidden></div>
  <div class="lock-flash" hidden><span>LOCKED</span></div>
</div>`;

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 데이터 나이(분) @param {string} iso */
const ageMinutes = (iso) => Math.round((Date.now() - Date.parse(iso)) / 60_000);

/** 룰의 측정 매개변수 — 지표 · 유종(round_metric)은 있는 게임만, 타깃은 BLACKJACK일 때만 @param {RoundRule} rule */
const ruleParams = (rule) => ({
  win_condition: rule.winCondition,
  round_metric: rule.metric,
  target_value: rule.winCondition === 'target_closest' ? rule.targetValue : undefined,
});

/**
 * @param {HTMLElement} root
 * @param {{ adapter: DataAdapter, random?: () => number, track?: TrackFn, onPageHide?: (cb: () => void) => void }} ctx
 *   track · onPageHide: 측정(해석 결정 #26) — 없으면 측정하지 않는다
 * @param {MapPickSpec} spec
 */
export async function mountMapPickGame(root, ctx, spec) {
  const random = ctx.random ?? Math.random;
  /** @type {TrackFn} */
  const track = ctx.track ?? (() => {});
  const score = spec.score ?? ((/** @type {SpotNode[]} */ list) => list);
  let scanText = spec.scanText ?? SCAN_TEXT;
  const zoneName = spec.zoneName ?? defaultZoneName;
  const dataset = spec.dataset ?? DATASET;
  root.innerHTML = TEMPLATE;
  const game = /** @type {HTMLElement} */ (root.querySelector('.game'));
  const stage = new LandscapeStage(game);
  /** 무대 안 요소 — 받는 쪽이 타입을 적으면(예: HTMLButtonElement) 그 타입으로 본다 @template {HTMLElement} T @param {string} sel @returns {T} */
  const $ = (sel) => /** @type {T} */ (/** @type {unknown} */ (game.querySelector(sel)));
  $('.question-text').textContent = scanText;

  /** @type {Phase} */
  let phase = 'loading';
  // 세션 요약 — 페이지가 숨거나 닫힐 때 한 번(game_session_end)
  const mountedAt = performance.now();
  const session = { roundsStarted: 0, roundsCompleted: 0, rerolls: 0, retries: 0, ranksOpens: 0, maxPlayers: 0 };
  ctx.onPageHide?.(() =>
    track('game_session_end', {
      rounds_started: session.roundsStarted,
      rounds_completed: session.roundsCompleted,
      rerolls: session.rerolls,
      retries: session.retries,
      ranks_opens: session.ranksOpens,
      max_players: session.maxPlayers,
      duration_sec: Math.round((performance.now() - mountedAt) / 1000),
      game_phase: phase,
    }),
  );
  /** @param {string} message @param {unknown} error */
  const fatal = (message, error) => {
    phase = 'error';
    showFatal(game, message, error, () => track('nav_home', { ui_source: 'fatal', game_phase: 'error' }));
  };

  /** @type {CartridgeData} */
  let data;
  /** @type {GeoAsset} */
  let geo;
  /** @type {DataMeta | null} */
  let meta;
  try {
    [data, geo, meta] = await Promise.all([
      ctx.adapter.loadData(dataset),
      ctx.adapter.loadAsset(GEO_ASSET),
      ctx.adapter.loadData(spec.metaDataset ?? META).catch(() => null),
    ]);
  } catch (e) {
    track('data_status', { dataset, data_source: 'none', data_ok: false });
    fatal('실시간 데이터를 불러오지 못했습니다.', e);
    return;
  }
  const nodes = spec.places ? spec.places(data) : data.nodes;
  const activeCount = activeNodes(nodes).length;
  const sample = meta?.source === 'sample';
  const dataSource = sample ? 'sample' : 'live'; // 화면의 LIVE · SAMPLE 표시와 같은 기준(메타가 없으면 LIVE)
  const dataAge = ageMinutes(data.updatedAt);
  if (activeCount < RULES.SECTOR_MIN_PLACES) {
    track('data_status', { dataset, data_source: dataSource, data_age_min: dataAge, data_ok: false });
    fatal(`지금 값이 있는 장소가 ${activeCount}곳뿐이라 게임을 열 수 없습니다.`, null);
    return;
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const stale = isStale(data.updatedAt, spec.staleMs ?? DATA_STALE_MS.places);
  track('game_ready', {
    data_source: dataSource,
    data_age_min: dataAge,
    data_stale: stale,
    active_places: activeCount,
    stage_rotated: stage.rotated,
    stage_w: stage.width,
    stage_h: stage.height,
    fullscreen_api: document.fullscreenEnabled === true,
    vibrate_api: typeof navigator.vibrate === 'function',
    load_ms: Math.round(performance.now()),
  });
  track('data_status', { dataset, data_source: dataSource, data_age_min: dataAge, data_ok: true });

  // ── 화면 요소 ──
  const hudTop = $('.hud-top');
  const hudBottom = $('.hud-bottom');
  const questionText = $('.question-text');
  const questionBanner = $('.question-banner');
  const ruleChip = $('.rule-chip');
  /** @type {HTMLButtonElement} */
  const rerollBtn = $('.reroll-btn');
  /** @type {HTMLButtonElement} */
  const fullscreenBtn = $('.fullscreen-btn');
  const hint = $('.hint');
  const revealActions = $('.reveal-actions');
  const lockFlash = $('.lock-flash');
  const tmLive = $('.tm-live');
  const tmTime = $('.tm-time');
  const tmSector = $('.tm-sector');

  // 데이터 신뢰 표시(QA 지침 2.4) — 샘플은 SAMPLE, 묵은 데이터는 LIVE 대신 '지연'(앰버). 실시간인 척하지 않는다.
  const delayed = stale && !sample;
  game.classList.toggle('is-sample', sample);
  game.classList.toggle('is-stale', stale);
  tmLive.textContent = sample ? 'SAMPLE' : delayed ? '지연' : 'LIVE';
  tmTime.textContent = `${formatStamp(data.updatedAt)} 갱신`;
  if (delayed) scanText = `⚠ 갱신이 늦어요 — ${formatStamp(data.updatedAt)} 기준 데이터`;
  $('.question-text').textContent = scanText;

  /**
   * HUD가 가리는 여백(무대 좌표) — 지도는 이 안쪽에 맞춘다. 돌아간 무대에서도 맞도록 offset 값을 쓴다.
   * 순위표 패널은 넣지 않는다 — 발표 중에도 지도가 움직이지 않게 패널은 지도 위에 겹쳐 뜬다(해석 결정 #25).
   */
  function measureInsets() {
    const H = game.clientHeight;
    const cs = getComputedStyle(hudTop); // 좌우 padding = 노치 안전 영역 + 여백
    return {
      top: hudTop.offsetTop + hudTop.offsetHeight + 6,
      right: (parseFloat(cs.paddingRight) || 10) + 2,
      bottom: H - hudBottom.offsetTop + 6,
      left: (parseFloat(cs.paddingLeft) || 10) + 2,
    };
  }

  /** 말풍선을 놓을 수 있는 세로 범위 — 상단·하단 HUD 사이 */
  const hudArea = () => ({ top: hudTop.offsetTop + hudTop.offsetHeight + 4, bottom: hudBottom.offsetTop - 4 });

  const renderer = new SvgMapCropRenderer($('.map-stage'), geo, { insets: measureInsets, points: nodes });
  const hud = new TouchHud($('.hud-layer'));
  const roulette = new RouletteView($('.roulette-host'));
  const result = new ResultView(
    $('.result-host'),
    {
      onNext: () => {
        track('round_next', { round_index: roundIndex, ui_source: 'panel' });
        void startRound({ reason: 'next' });
      },
      onRetry: () => {
        if (!round) return;
        track('round_retry', { round_index: roundIndex });
        session.retries++;
        void startRound({ reason: 'retry', sector: round.sector, rerolls: 0 });
      },
      onClose: () => {
        result.hide();
        game.classList.remove('ranks-open');
        track('ranks_close', { round_index: roundIndex });
      },
      homeHref: HUB_URL,
    },
    { toLocal: (x, y) => stage.toLocal(x, y) },
  );
  const tracker = createSelectionTracker();

  /** @type {{ sector: MapSector, members: SpotNode[], rule: RoundRule, cartridge: GameCartridge } | null} */
  let round = null;
  /** 이번 판 결과 — 손가락 자리 말풍선(슬롯별)과 순위표에 쓴다 @type {{ ranked: RankedEntry[], rule: RoundRule, bubbles: Map<number, HudResult> } | null} */
  let revealed = null;
  let rerollsLeft = 0;
  let gen = 0;
  let raf = 0;
  let lastHint = '';
  // 측정용 판 상태 — round_index는 다시 뽑기를 빼고 1부터 는다
  let roundIndex = 0;
  /** @type {RoundReason} */
  let roundReason = 'first';
  let pickStartedAt = 0;
  let lockedAt = 0;
  let lockResets = 0;
  let lastProgress = 0;
  /** 게이지가 처음부터인 이유 — 안내 줄에 잠깐 보인다(QA 지침 1.2 · 2.2) */
  let notice = { text: '', until: 0 };
  /** 락온 에스컬레이션 단계(0 · 1 · 2) — 오를 때마다 한 번 진동한다 @type {0 | 1 | 2} */
  let tension = 0;
  /** 이번 판에 돌던 게이지가 끊긴 횟수 — RULES.COACH_AFTER_RESETS부터 코칭(QA 지침 1.3) */
  let cutStreak = 0;

  /** @param {Phase} p */
  function setPhase(p) {
    phase = p;
    game.dataset.phase = p;
  }

  /** 화면 좌표 → 지도 좌표 @param {number} cx @param {number} cy */
  const toMap = (cx, cy) => {
    const l = stage.toLocal(cx, cy);
    return renderer.localToMap(l.x, l.y);
  };

  /** 이번 판의 완전한 GameCartridge(해석 결정 #2) — 노드 값은 이번 룰로 판정할 값이다. @param {MapSector} sector @param {RoundRule} rule */
  const roundCartridge = (sector, rule) => buildRound({ ...data, id: spec.id, title: spec.title, nodes: score(nodes, rule) }, sector, rule, spec.question);

  /**
   * 오클릭 방어(QA 지침 2.3) — 손가락이 판에 닿아 있는 동안은 상단 버튼(🏠 · 🔄 · ⛶)을 잠근다.
   * 여럿이 동시에 손을 뻗다 버튼을 스쳐도 허브로 나가거나 다시 뽑히지 않게. 잠긴 버튼은 CSS로 눌리지 않게(pointer-events)
   * 하므로, 그 위에 올린 손가락은 상단 바 바탕처럼 판의 일부로 잡힌다. PC 디버그 핀은 손가락이 아니라서 잠그지 않는다.
   */
  const syncHolding = () => game.classList.toggle('is-holding', input.activeTouches().length > 0);
  /** 잠긴 동안 눌린 상단 버튼은 무시한다 @param {Event} e @returns {boolean} 막았으면 true */
  const blockWhileHolding = (e) => {
    if (!game.classList.contains('is-holding')) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    return true;
  };

  // ── 입력(Chwazi식: 손가락이 화면에 닿아 있는 동안만 플레이어) ──
  // 상단 바 바탕도 판이다 — 버튼(button · a)만 UI라 건드리지 않는다("화면 어디를 눌러도 가장 가까운 빈 장소로", 명세 §5.4).
  const input = attachPointerInput(game, {
    down(key, cx, cy, pinned) {
      syncHolding();
      if (phase !== 'pick') return;
      const m = toMap(cx, cy);
      tracker.down(key, m.x, m.y, { pinned });
    },
    move(key, cx, cy) {
      if (phase !== 'pick') return;
      const m = toMap(cx, cy);
      // 선택 단계가 열리기 전에 올려 둔 손가락은 움직이는 순간 등록한다.
      if (key.startsWith('t:') && !tracker.has(key)) tracker.down(key, m.x, m.y);
      else tracker.move(key, m.x, m.y);
    },
    up(key) {
      syncHolding();
      if (phase === 'pick') tracker.up(key);
    },
    hitPin(cx, cy) {
      const l = stage.toLocal(cx, cy);
      for (const p of tracker.players()) {
        if (!p.key.startsWith('m:')) continue;
        const c = renderer.mapToLocal(p.x, p.y);
        if (Math.hypot(c.x - l.x, c.y - l.y) <= PIN_HIT_PX) return p.key;
      }
      return null;
    },
  });

  renderer.onRelayout = () => {
    if (phase === 'pick') tracker.setTargets(renderer.getTargets(), { hysteresis: renderer.pxToMap(SNAP_HYSTERESIS_PX) });
    else if (phase === 'locked') drawHud(1, true);
    else if (phase === 'reveal') drawResultHud(); // 화면이 돌아가도 손가락 자리를 지도와 함께 옮긴다
  };

  // ── 버튼 ──
  rerollBtn.addEventListener('click', (e) => {
    if (blockWhileHolding(e) || phase !== 'pick' || rerollsLeft <= 0) return;
    if (round) track('round_reroll', { round_index: roundIndex, ...ruleParams(round.rule), target_value: undefined }); // 버리는 룰
    session.rerolls++;
    void startRound({ reason: 'reroll', rerolls: rerollsLeft - 1 });
  });

  // 발표 화면의 [📋 순위표] [🎲 다음 판]
  revealActions.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-act]') : null;
    if (!(btn instanceof HTMLButtonElement) || phase !== 'reveal') return;
    if (btn.dataset.act === 'ranks') openRanks();
    if (btn.dataset.act === 'next') {
      track('round_next', { round_index: roundIndex, ui_source: 'bar' });
      void startRound({ reason: 'next' });
    }
  });

  // 허브로 가는 링크 — 상단 🏠, 순위표의 [🏠 메인 허브]. 상단 🏠은 손가락이 판에 있는 동안 잠긴다(먼저 건 리스너가 막는다).
  $('.hud-home').addEventListener('click', blockWhileHolding);
  $('.hud-home').addEventListener('click', () => track('nav_home', { ui_source: 'hud', game_phase: phase }), { passive: true });
  $('.result-host').addEventListener(
    'click',
    (e) => {
      if (e.target instanceof Element && e.target.closest('a[href]')) track('nav_home', { ui_source: 'panel', game_phase: phase });
    },
    { passive: true },
  );

  // 무대 회전 여부가 바뀔 때만(무대는 같은 이벤트로 먼저 다시 잰다)
  let wasRotated = stage.rotated;
  const onViewport = () => {
    if (stage.rotated === wasRotated) return;
    wasRotated = stage.rotated;
    track('orientation_change', { stage_rotated: stage.rotated, stage_w: stage.width, stage_h: stage.height });
  };
  window.addEventListener('resize', onViewport, { passive: true });
  window.addEventListener('orientationchange', onViewport, { passive: true });

  // 전체 화면(안드로이드 등 지원하는 브라우저만) — 주소창을 없애 지도를 넓게 쓴다. 가능하면 가로로 고정한다.
  if (document.fullscreenEnabled) {
    fullscreenBtn.hidden = false;
    fullscreenBtn.addEventListener('click', async (e) => {
      if (blockWhileHolding(e)) return;
      const turningOn = !document.fullscreenElement;
      try {
        if (!turningOn) {
          await document.exitFullscreen();
          track('fullscreen_toggle', { fullscreen_state: 'off', success: true });
          return;
        }
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        track('fullscreen_toggle', { fullscreen_state: 'on', success: true });
        const orientation = /** @type {any} */ (screen.orientation);
        await orientation?.lock?.('landscape').catch(() => {});
      } catch {
        // 막혀도 게임은 그대로 된다
        track('fullscreen_toggle', { fullscreen_state: turningOn ? 'on' : 'off', success: false });
      }
    });
  }

  // ── 라운드 흐름 ──
  /** @param {{ reason: RoundReason, sector?: MapSector, rerolls?: number }} o */
  async function startRound(o) {
    const my = ++gen;
    stopLoop();
    rerollsLeft = o.rerolls ?? RULES.REROLLS_PER_ROUND;
    roundReason = o.reason;
    if (o.reason !== 'reroll') {
      roundIndex++;
      session.roundsStarted++;
    }

    setPhase('overview');
    tracker.reset();
    hud.clear();
    result.hide();
    roulette.hide();
    renderer.clearReveal();
    revealed = null;
    game.classList.remove('ranks-open');
    revealActions.hidden = true;
    hint.hidden = false; // 안내 자리를 먼저 되돌린다 — 하단 바 높이로 지도 여백을 잰다
    rerollBtn.hidden = true;
    lockFlash.hidden = true;
    showQuestion(scanText);
    tmSector.textContent = 'SECTOR: 서울 전역 스캔';
    setHint('구역과 룰을 뽑는 중…');
    renderer.showOverview();

    // 확대했을 때 화면에 N곳이 들어오도록 — 화면 비율과, 보통 크기 마커를 겹치지 않게 놓을 수 있는 수에 맞춘다(해석 결정 #11)
    const planned =
      o.sector ??
      drawSector(nodes, {
        random,
        aspect: renderer.safeAspect(),
        max: Math.max(RULES.SECTOR_MIN_PLACES, Math.min(RULES.SECTOR_MAX_PLACES, renderer.markerCapacity())),
        name: zoneName,
      });
    const rule = spec.drawRule(sectorMembers(planned, nodes), random);
    round = { sector: planned, members: sectorMembers(planned, nodes), rule, cartridge: roundCartridge(planned, rule) };

    await sleep(RULES.OVERVIEW_MS);
    if (my !== gen) return;

    setPhase('roulette');
    await roulette.spin({
      title: spec.rouletteTitle,
      reels: [{ kind: 'zone', items: decoyZones(planned), final: planned.sectorName }, ...spec.reels(rule)],
      caption: `${planned.sectorName} · ${spec.caption(rule)}`,
      durationMs: RULES.ROULETTE_MS,
    });
    if (my !== gen) return;
    track('roulette_spin', { round_index: roundIndex, round_reason: roundReason, level_name: planned.sectorName, ...ruleParams(rule) });
    await sleep(ROULETTE_HOLD_MS);
    if (my !== gen) return;
    roulette.hide();

    showQuestion(round.cartridge.question, rule.winCondition); // 줌하기 전에 — 상단 바 높이로 지도 여백을 잰다
    rerollBtn.hidden = rerollsLeft <= 0;
    setPhase('zoom');
    setHint('');
    // 멤버는 줌하는 순간 확정한다 — 확대한 화면에 보이는 장소 전부(질문 줄 수로 HUD 높이가 달라져도 맞게)
    const members = await renderer.zoomToSector(planned, activeNodes(nodes), { minCount: RULES.SECTOR_MIN_PLACES });
    if (my !== gen) return;
    const sector = { ...planned, sectorId: planned.sectorId.replace(/_\d+$/, `_${members.length}`), stationIds: members.map((n) => n.id) };
    round = { sector, members, rule, cartridge: roundCartridge(sector, rule) };
    tmSector.textContent = `SECTOR: ${sector.sectorName} (${members.length}곳)`;

    tracker.setTargets(renderer.getTargets(), { hysteresis: renderer.pxToMap(SNAP_HYSTERESIS_PX) });
    setPhase('pick');
    pickStartedAt = performance.now();
    lockResets = 0;
    lastProgress = 0;
    notice = { text: '', until: 0 };
    setTension(0);
    cutStreak = 0;
    hud.setCoach(false);
    track('level_start', { level_name: sector.sectorName, round_index: roundIndex, round_reason: roundReason, ...ruleParams(rule), place_count: members.length });
    // 줌 도중에 미리 올려 둔 손가락도 바로 플레이어로 등록한다.
    for (const t of input.activeTouches()) {
      const m = toMap(t.x, t.y);
      tracker.down(t.key, m.x, m.y);
    }
    startLoop();
  }

  /**
   * 질문 — 룰이 있으면 앞에 방향 기호(▲ 가장 많은 · 높은 · 비싼 / ▼ 가장 적은 · 낮은 · 싼 / ◎ ~에 가장 가까운)를 달고
   * 룰 부분과 질문 테두리를 같은 색으로 칠한다(QA 지침 1.2 · 2.1). 테이블 건너편에서 거꾸로 보면 ▲가 ▼로 보이므로
   * 색이 룰마다 고정이고 ▼는 속이 빈 고리로 그린다. 기호는 룰 이름 배지가 아니다 — 말은 질문 하나뿐이다(해석 결정 #19).
   * @param {string} text @param {RoundRule['winCondition']} [win]
   */
  function showQuestion(text, win) {
    const parts = win ? splitQuestion(text) : null;
    if (parts) {
      const key = document.createElement('em');
      key.className = 'rule-key';
      key.textContent = parts[1];
      questionText.replaceChildren(parts[0], key);
    } else {
      questionText.textContent = text;
    }
    ruleChip.hidden = !win;
    ruleChip.textContent = win ? RULE_MARK[win] : '';
    if (win) questionBanner.dataset.win = win;
    else delete questionBanner.dataset.win;
  }

  /** 슬롯에서 스쳐 지나갈 가짜 구역 이름 @param {MapSector} sector */
  function decoyZones(sector) {
    const pool = nodes.filter((n) => zoneName(n) !== sector.sectorName);
    return Array.from({ length: DECOYS }, () => zoneName(pool[Math.floor(random() * pool.length)]));
  }

  function startLoop() {
    stopLoop();
    const step = () => {
      if (phase !== 'pick') return;
      const t = tracker.tick();
      showChanges(tracker.takeEvents());
      setTension(lockTension(t.progress, t.locked));
      if (t.progress < lastProgress) lockResets++; // 게이지가 0이 아닌 값에서 떨어졌다(손가락을 떼거나 더하거나 장소를 바꿈)
      lastProgress = t.progress;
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

  /**
   * 추적기의 플레이어 → HUD(무대 좌표). 발표 때는 슬롯별 결과를 붙여 말풍선을 순위 · 값으로 바꾼다.
   * @param {PlayerPointer[]} players @param {Map<number, HudResult>} [results]
   * @returns {HudPlayer[]}
   */
  function toHud(players, results) {
    return players.map((p) => {
      const c = renderer.mapToLocal(p.x, p.y);
      const m = renderer.markerLocalPos(p.targetId);
      return { key: p.key, slot: p.slot, x: c.x, y: c.y, tx: m?.x ?? null, ty: m?.y ?? null, label: byId.get(p.targetId)?.label ?? '', result: results?.get(p.slot) };
    });
  }

  /**
   * 게이지가 처음부터인 이유를 그 자리에 보인다(QA 지침 1.2 · 2.2, 해석 결정 #28).
   * 뗀 손가락은 늘 ✕ 잔상, 9번째 손가락은 늘 '8명까지'. 합류 · 장소 변경은 돌던 게이지(RESET_NOTICE_PROGRESS 이상)를 끊었을 때만
   * ⚡ · ↔를 그린다 — 처음 손가락을 하나씩 올리는 동안은 조용하다. 게이지를 끊었으면 안내 줄에도 누가 왜 끊었는지 잠깐 적는다.
   * @param {TrackerEvent[]} events
   */
  function showChanges(events) {
    if (!events.length) return;
    /** 게이지를 끊은 변화 — 종류별 슬롯 @type {Map<TrackerEvent['type'], number[]>} */
    const cut = new Map();
    let full = false;
    for (const e of events) {
      const interrupted = e.type !== 'full' && e.progress >= RESET_NOTICE_PROGRESS;
      if (e.type === 'leave' || e.type === 'full' || interrupted) {
        const c = renderer.mapToLocal(e.x, e.y);
        hud.flash(e.type, c.x, c.y, e.slot);
      }
      if (e.type === 'full') full = true;
      else if (interrupted) cut.set(e.type, [...(cut.get(e.type) ?? []), e.slot]);
    }
    /** @param {number[]} slots */
    const who = (slots) => [...new Set(slots)].map((s) => `P${s + 1}`).join(' · ');
    let text = '';
    if (cut.has('leave')) text = `✕ ${who(cut.get('leave') ?? [])} 이탈 · 게이지 처음부터`;
    else if (cut.has('join')) text = `⚡ ${who(cut.get('join') ?? [])} 합류 · 게이지 처음부터`;
    else if (cut.has('switch')) text = `↔ ${who(cut.get('switch') ?? [])} 장소 변경 · 게이지 처음부터`;
    else if (full) text = `✋ ${RULES.MAX_PLAYERS}명까지예요 · 더 올린 손가락은 빠져요`;
    if (text) notice = { text, until: performance.now() + RESET_NOTICE_MS };
    // 무한 리셋 완화(QA 지침 1.3) — 자꾸 끊기면 탓하지 않고 다 같이 멈추자고 코칭한다(가장자리 스캔 라인 + 안내 줄)
    if (cut.size && ++cutStreak === RULES.COACH_AFTER_RESETS) hud.setCoach(true);
  }

  /**
   * 락온 에스컬레이션(QA 지침 2.2) — 버틴 지 1.5초면 긴장, 2.4초면 막판. 단계가 오를 때마다 짧게 진동하고(되는 기기만),
   * 조준선 · 화면 가장자리 · 안내 줄이 함께 고조된다. 게이지가 끊기면 평소로 돌아간다.
   * @param {0 | 1 | 2} level
   */
  function setTension(level) {
    if (level === tension) return;
    if (level > tension) buzz(level === 2 ? TENSION_BUZZ_MS.final : TENSION_BUZZ_MS.tense);
    tension = level;
    hud.setTension(level);
    hint.classList.toggle('is-tense', level >= 1);
  }

  /**
   * 진동은 보너스다 — 시각 피드백이 기본(CLAUDE.md 7장). iOS Safari에는 vibrate가 없고,
   * 크롬은 페이지에서 한 번이라도 탭(손을 뗌)한 뒤에만 허용한다(손가락을 올린 채 맞는 첫 판은 진동 없음).
   * @param {number | number[]} pattern
   */
  function buzz(pattern) {
    const activation = /** @type {{ hasBeenActive?: boolean } | undefined} */ (/** @type {any} */ (navigator).userActivation);
    if (typeof navigator.vibrate !== 'function' || !(activation?.hasBeenActive ?? true)) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // 무시
    }
  }

  /** 게이지가 자꾸 끊긴 판인가 — 락온할 때까지 코칭한다 */
  const coaching = () => cutStreak >= RULES.COACH_AFTER_RESETS;

  /** @param {number} progress @param {boolean} locked */
  function drawHud(progress, locked) {
    const players = tracker.players();
    renderer.setOccupancy(new Map(players.map((p) => [p.targetId, p.slot])));
    hud.render(toHud(players), progress, locked, hudArea());
    // Chwazi식 안내: 모두가 손가락을 올린 채 버텨야 진행된다. 한 명이라도 떼거나 더 올리면 게이지가 처음부터 — 그 이유를 잠깐 먼저 보인다.
    const n = players.length;
    if (locked) setHint(`${n}명 LOCKED`);
    else if (performance.now() < notice.until) setHint(notice.text);
    else if (n === 0) setHint(coaching() ? '🙌 하나 둘 셋에 다 같이 올리고 꾹 멈춰요' : '모두 각자 장소에 손가락을 올리세요 (2~8명)');
    else if (n < RULES.MIN_PLAYERS) setHint(`${n}명 인식 · 한 명 더 올려야 시작돼요`);
    else if (coaching()) setHint(`${n}명 · 다 같이 꾹 멈춰요 · LOCKING ${Math.round(progress * 100)}%`);
    else setHint(`${n}명 인식 · 손을 떼지 마세요 · LOCKING ${Math.round(progress * 100)}%`);
  }

  /** 안내 문구 — 비어 있어도 자리는 남긴다(높이가 바뀌면 지도 배치가 문구 밑으로 깔린다). @param {string} text */
  function setHint(text) {
    if (text === lastHint) return;
    lastHint = text;
    hint.textContent = text || '\u00A0'; // 보통 공백은 접혀서 줄 높이가 사라진다 — 줄바꿈 없는 공백으로 자리를 남긴다
    hint.style.visibility = text ? 'visible' : 'hidden';
  }

  async function onLocked() {
    const my = gen;
    stopLoop();
    lockedAt = performance.now();
    setPhase('locked');
    setTension(0);
    hud.setCoach(false);
    drawHud(1, true);
    buzz([70, 40, 140]);
    lockFlash.hidden = false;
    await sleep(LOCK_FLASH_MS);
    if (my !== gen) return;
    lockFlash.hidden = true;
    reveal();
  }

  /** 장소별 기준 시각이 전체와 다르면 카드에 적는다 @param {SpotNode} node */
  const timeNote = (node) => {
    const t = node.meta?.ppltnTime;
    return t && t !== data.updatedAt ? `${formatStamp(t)} 기준` : '';
  };

  /**
   * 발표 — 지도와 마커는 고르던 자리 그대로 두고, 손가락 자리의 말풍선에서 값이 0부터 올라간 뒤 순위가 찍힌다.
   * 순위표(오른쪽 패널)는 [📋 순위표]를 누를 때만 연다(해석 결정 #25).
   */
  function reveal() {
    if (!round) return;
    const my = gen;
    const r = round;
    const ranked = rankPicks({ winCondition: r.rule.winCondition, targetValue: r.rule.targetValue, picks: tracker.picks(), nodes: score(r.members, r.rule) });
    const labels = rankLabels(ranked);
    // 포토 피니시(QA 지침 1.1 · 2.2) — 안전권은 먼저 확정하고, 꼴찌 후보만 늦게 · 끝에서 감속하며 결착한다
    const photo = photoFinishSlots(ranked);
    /** @type {Map<number, HudResult>} */
    const bubbles = new Map();
    for (const e of ranked) {
      const l = labels.get(e.slot);
      if (l) bubbles.set(e.slot, { ...l, value: e.node.metricValue, unit: e.node.metricUnit, isFirst: e.isFirst, isLast: e.isLast, photo: photo.has(e.slot) });
    }
    revealed = { ranked, rule: r.rule, bubbles };
    trackLevelEnd(r, ranked);
    setPhase('reveal');
    setHint('📸 꼴찌 가리는 중…');
    rerollBtn.hidden = true; // 질문은 그대로 둔다 — 무엇으로 가렸는지 보이게
    renderer.reveal(ranked);
    drawResultHud();
    void hud.countUp().then(() => {
      if (my !== gen || phase !== 'reveal') return;
      hud.showRanks();
      renderer.showRanks();
      // 안내 자리에 [📋 순위표] [🎲 다음 판] — 안내와 같은 높이라 하단 바(지도 여백)가 바뀌지 않는다
      hint.hidden = true;
      revealActions.hidden = false;
    });
  }

  /**
   * 발표가 시작될 때 한 번 — 이 판의 결과 요약(level_end).
   * @param {{ sector: MapSector, members: SpotNode[], rule: RoundRule }} r @param {RankedEntry[]} ranked
   */
  function trackLevelEnd(r, ranked) {
    /** @type {Map<number, number>} */
    const scoreCount = new Map();
    for (const e of ranked) scoreCount.set(e.score, (scoreCount.get(e.score) ?? 0) + 1);
    /** @param {(e: RankedEntry) => boolean} pick */
    const labelsOf = (pick) => ranked.filter(pick).map((e) => e.node.label).join('/') || undefined;
    session.roundsCompleted++;
    session.maxPlayers = Math.max(session.maxPlayers, ranked.length);
    track('level_end', {
      level_name: r.sector.sectorName,
      round_index: roundIndex,
      round_reason: roundReason,
      win_condition: r.rule.winCondition,
      round_metric: r.rule.metric,
      place_count: r.members.length,
      players: ranked.length,
      time_to_lock_ms: Math.round(lockedAt - pickStartedAt),
      lock_resets: lockResets,
      tie_count: ranked.filter((e) => (scoreCount.get(e.score) ?? 0) > 1).length,
      all_tied: ranked.length > 1 && ranked.every((e) => e.rank === ranked[0].rank),
      debug_pins: tracker.players().some((p) => p.key.startsWith('m:')),
      picked_ids: tracker
        .picks()
        .map((p) => p.nodeId)
        .join(','),
      winner_label: labelsOf((e) => e.isFirst),
      loser_label: labelsOf((e) => e.isLast),
    });
  }

  /** 손가락 자리마다 순위와 값 — 손을 떼도 자리는 남는다(락온한 추적기는 손가락을 놓지 않는다). */
  function drawResultHud() {
    if (revealed) hud.render(toHud(tracker.players(), revealed.bubbles), 1, true, hudArea());
  }

  /** 순위표(오른쪽 패널) — 누를 때만 연다. 지도는 움직이지 않고 패널이 그 위에 겹친다. */
  function openRanks() {
    if (!revealed) return;
    const { ranked, rule } = revealed;
    const copy = spec.result(rule);
    track('ranks_open', { round_index: roundIndex });
    session.ranksOpens++;
    game.classList.add('ranks-open'); // 발표 버튼은 자리만 남기고 숨긴다
    result.show({
      ranked,
      winCondition: rule.winCondition,
      sample,
      stale: delayed,
      updatedAt: data.updatedAt,
      copy: { ...copy, details: (node) => [...copy.details(node), timeNote(node)] },
    });
  }

  await startRound({ reason: 'first' });
}

/**
 * @param {HTMLElement} game @param {string} message @param {unknown} error
 * @param {() => void} [onHome] [🏠 메인 허브]를 누를 때(측정)
 */
function showFatal(game, message, error, onHome) {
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
  if (onHome) game.querySelector('.fatal-actions a')?.addEventListener('click', onHome, { passive: true });
}
