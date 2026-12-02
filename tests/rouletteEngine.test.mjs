import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { RULES } from '../src/engine/rules.js';
import { activeNodes, createSeededRandom, drawOne, drawRule, drawSector, drawTarget, drawTargetWithin, frameByCount, niceRound, sectorMembers } from '../src/engine/rouletteEngine.js';

// 실데이터 표본(2026-12-02 11:35) — 실시간 데이터는 커밋하지 않는다(해석 결정 #18)
const live = JSON.parse(readFileSync(new URL('./fixtures/places_live.json', import.meta.url), 'utf8'));
const nodes = live.nodes;
/** @param {{ x: number, y: number, w: number, h: number }} b @param {{ svgX: number, svgY: number }} n */
const EPS = 1e-6;
const inBox = (b, n) => n.svgX >= b.x - EPS && n.svgX <= b.x + b.w + EPS && n.svgY >= b.y - EPS && n.svgY <= b.y + b.h + EPS;

test('확대한 화면 안의 장소 수는 판마다 대체로 8~20 사이에서 랜덤이고 범위 전체가 나온다', () => {
  const random = createSeededRandom(7);
  const counts = new Set();
  let inRange = 0;
  for (let i = 0; i < 400; i++) {
    const s = drawSector(nodes, { random, aspect: 2.4 });
    const n = s.stationIds.length;
    assert.ok(n >= RULES.SECTOR_MIN_PLACES, `최소 ${RULES.SECTOR_MIN_PLACES}곳`);
    assert.equal(new Set(s.stationIds).size, n, '멤버 중복 없음');
    if (n <= RULES.SECTOR_MAX_PLACES) inRange++;
    counts.add(n);
  }
  assert.ok(inRange >= 380, `거의 모든 판이 8~20곳(같은 거리 동률일 때만 넘친다): ${inRange}/400`);
  for (let n = RULES.SECTOR_MIN_PLACES; n <= RULES.SECTOR_MAX_PLACES; n++) assert.ok(counts.has(n), `${n}곳 구역도 나온다`);
});

test('상자 안의 장소는 모두 멤버(선택 가능)이고 상자 밖은 아니다 — 상자는 화면 비율을 따른다', () => {
  for (const aspect of [2.4, 1.6, 0.6]) {
    const s = drawSector(nodes, { centerId: 'POI009', count: 12, aspect });
    assert.equal(s.sectorName, '광화문·덕수궁 일대');
    assert.equal(s.stationIds[0], 'POI009');
    assert.ok(Math.abs(s.viewBox.w / s.viewBox.h - aspect) < 0.02, '상자 비율 = 화면 비율');
    const ids = new Set(s.stationIds);
    for (const n of nodes) assert.equal(inBox(s.viewBox, n), ids.has(n.id), `${n.id} ${n.label}`);
    assert.equal(s.stationIds.length, 12);
  }
});

test('frameByCount: 다음 장소가 들어오기 전까지만 여유를 둔다', () => {
  const pts = [0, 100, 200, 300, 400].map((x, i) => ({ id: `P${i}`, label: '', svgX: x, svgY: 0, metricValue: 1, metricUnit: '명' }));
  const { members, box } = frameByCount(pts, pts[0], 3, 2);
  assert.deepEqual(members.map((m) => m.id), ['P0', 'P1', 'P2', 'P3'].slice(0, members.length));
  assert.ok(members.length >= 3);
  assert.ok(box.w / 2 >= 300, '최소 반폭 300 m');
});

test('같은 시드면 같은 구역·룰(재현 가능)', () => {
  const a = createSeededRandom(42);
  const b = createSeededRandom(42);
  for (let i = 0; i < 20; i++) {
    const sa = drawSector(nodes, { random: a });
    const sb = drawSector(nodes, { random: b });
    assert.deepEqual(sa, sb);
    assert.deepEqual(drawRule(sectorMembers(sa, nodes), { random: a }), drawRule(sectorMembers(sb, nodes), { random: b }));
  }
});

test('활성 장소가 8곳 미만이면 구역을 만들지 않는다', () => {
  const few = nodes.slice(0, 7);
  assert.throws(() => drawSector(few), RangeError);
  const broken = nodes.map((n, i) => (i < 115 ? { ...n, metricValue: Number.NaN } : n));
  assert.equal(activeNodes(broken).length, 6);
  assert.throws(() => drawSector(broken), RangeError);
});

test('룰은 세 가지가 모두 나오고 BLACKJACK 타깃은 구역 평균 부근의 읽기 좋은 수', () => {
  const random = createSeededRandom(3);
  const members = sectorMembers(drawSector(nodes, { centerId: 'POI014', count: 15 }), nodes);
  const mean = members.reduce((s, n) => s + n.metricValue, 0) / members.length;
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const r = drawRule(members, { random });
    seen.add(r.winCondition);
    if (r.winCondition === 'target_closest') {
      assert.ok(r.targetValue >= niceRound(mean * (1 - RULES.BLACKJACK_TARGET_SPREAD)) - 100);
      assert.ok(r.targetValue <= niceRound(mean * (1 + RULES.BLACKJACK_TARGET_SPREAD)) + 100);
    } else {
      assert.equal(r.targetValue, undefined);
    }
  }
  assert.deepEqual([...seen].sort(), ['highest', 'lowest', 'target_closest']);
});

test('비율용 타깃(drawTargetWithin)은 구역 값의 최소~최대 사이, 0.5 단위', () => {
  const members = [12.3, 18.9, 15.0, 31.4].map((v, i) => ({ id: `P${i}`, label: '', svgX: 0, svgY: 0, metricValue: v, metricUnit: '%' }));
  const random = createSeededRandom(11);
  for (let i = 0; i < 300; i++) {
    const t = drawTargetWithin(members, random);
    assert.ok(t >= 12 && t <= 31.5, `범위: ${t}`); // 반올림으로 끝에서 0.5 안쪽까지는 벗어날 수 있다
    assert.equal(t * 2, Math.round(t * 2), `0.5 단위: ${t}`);
  }
  assert.equal(drawTargetWithin(members, () => 0), 12.5); // 12.3 → 12.5
  assert.equal(drawTargetWithin(members, () => 0.999999), 31.5); // 31.4 → 31.5
  assert.equal(drawTargetWithin(members, () => 0.25, 0.1), 17.1); // 0.1 단위도 부동소수점 꼬리 없이(17.075 → 17.1)
  // drawRule은 타깃 함수를 바꿔 쓸 수 있다
  const rule = drawRule(members, { random: () => 0.99, target: () => 42 });
  assert.deepEqual(rule, { winCondition: 'target_closest', targetValue: 42 });
});

test('drawOne은 목록에서 고르게 하나를 뽑는다', () => {
  const random = createSeededRandom(5);
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(drawOne(['a', 'b', 'c', 'd'], random));
  assert.deepEqual([...seen].sort(), ['a', 'b', 'c', 'd']);
  assert.throws(() => drawOne([]), RangeError);
});

test('niceRound', () => {
  assert.equal(niceRound(18437), 18400);
  assert.equal(niceRound(4321), 4300);
  assert.equal(niceRound(4330), 4350);
  assert.equal(niceRound(437), 440);
  assert.equal(niceRound(3), 10);
  assert.equal(drawTarget([{ metricValue: 1000 }], () => 0.5), 1000);
});
